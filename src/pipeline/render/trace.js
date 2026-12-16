import { cacheRaster, depthEpsilon, snap, toneBand } from './raster.js'
import { centerFirst, colorDistance, primitiveMap } from './resolve.js'
import { hex, voteInspector } from './votes.js'
import { bindColorGroups, groupVotes, summarizeGroups } from './color-groups.js'
import { traceVisibility } from './visibility.js'
import { traceBands } from './bands.js'
import { fitRegions } from '../motion/rigid.js'

import { neighbor } from '../../timing.js'

const S = 4

// One-based frame pairs are explicit. A manual query across a gap can test a
// reveal, but never makes those poses neighbors for a temporal filter.
function neighbors(frame, count, loop) {
  const adjacent = [-1, 1].map((step) => neighbor(frame - 1, step, count, loop))
  return [...new Set(adjacent)].filter((t) => t !== null).map((t) => t + 1)
}

function requests(points, n, count, loop) {
  if (!Array.isArray(points) || !points.length) throw Error('points 需要至少一个采样位置')
  const validFrame = (t) => Number.isInteger(t) && t >= 1 && t <= count
  return points.map((p) => {
    if (!p || Object.keys(p).some((k) => !['frame', 'x', 'y', 'targets'].includes(k)))
      throw Error('采样点字段无效')
    const { frame, x, y } = p
    if (!validFrame(frame)) throw Error('frame 从 1 开始，不能超过动作帧数')
    if (![x, y].every((v) => Number.isInteger(v) && v >= 0 && v < n))
      throw Error('x、y 必须是画布内的整数坐标')
    const adjacent = neighbors(frame, count, loop)
    const targets = p.targets === undefined ? adjacent : p.targets
    if (
      !Array.isArray(targets) ||
      (!targets.length && p.targets !== undefined) ||
      !targets.every(validFrame) ||
      new Set(targets).size !== targets.length
    )
      throw Error('targets 需要不重复的目标帧号')
    return { frame, x, y, adjacent, targets }
  })
}

// Compare the exact projected point against all rendered triangles. Looking up
// a nearby depth-buffer texel would misclassify thin occluders and sloped faces.
function barycentric(v, a, b, c, x, y) {
  const ux = v[b] - v[a],
    uy = v[b + 1] - v[a + 1]
  const vx = v[c] - v[a],
    vy = v[c + 1] - v[a + 1]
  const det = ux * vy - uy * vx
  if (Math.abs(det) < 1e-9) return null
  const rx = x - v[a],
    ry = y - v[a + 1]
  const u = (rx * vy - ry * vx) / det,
    w = (ry * ux - rx * uy) / det
  return [1 - u - w, u, w]
}

function visibility(v, topology, primitive, face, x, y, z) {
  let nearest = z,
    occluder,
    tie = false
  for (let i = 0; i < topology.length; i += 3) {
    const other = i / 3 + 1
    if (other === face || !primitive[other]) continue
    const a = 4 * topology[i],
      b = 4 * topology[i + 1],
      c = 4 * topology[i + 2]
    if (
      x < Math.min(v[a], v[b], v[c]) ||
      x > Math.max(v[a], v[b], v[c]) ||
      y < Math.min(v[a + 1], v[b + 1], v[c + 1]) ||
      y > Math.max(v[a + 1], v[b + 1], v[c + 1])
    )
      continue
    const weights = barycentric(v, a, b, c, x, y)
    if (!weights || Math.min(...weights) < -1e-9) continue
    const depth = weights[0] * v[a + 2] + weights[1] * v[b + 2] + weights[2] * v[c + 2]
    if (depth > nearest + depthEpsilon) {
      nearest = depth
      occluder = other
    } else if (Math.abs(depth - z) <= depthEpsilon) tie = true
  }
  if (occluder) return { status: 'occluded', occluder }
  if (tie) return { status: 'uncertain', reason: 'depth-tie' }
  return { status: 'visible' }
}

function observeFrame(cache, n, primitive, orders, frame, views, explain, classify) {
  const { sample, grid, details, refined, data, delta } = views
  // Keep only one pose's projected vertices, on exactly the production grid.
  const projections = new Map()
  function verticesOn(density) {
    if (!projections.has(density)) {
      const positions = data.slice()
      for (let i = 0; i < data.length; i += 4) {
        positions[i] = snap(data[i] + (delta ? delta[i / 2] : 0), density)
        positions[i + 1] = snap(data[i + 1] + (delta ? delta[i / 2 + 1] : 0), density)
      }
      projections.set(density, positions)
    }
    return projections.get(density)
  }
  const { topology } = cache
  const materials = new Map()
  const vertices = (face) => {
    const i = (face - 1) * 3
    return [4 * topology[i], 4 * topology[i + 1], 4 * topology[i + 2]]
  }
  function materialAt(face) {
    if (materials.has(face)) return materials.get(face)
    const mesh = cache.layouts.findLast((l) => l.faceStart < face)
    const local = (face - 1 - mesh.faceStart) * 3
    const batch = mesh.batches.find((p) => local >= p.start && local < p.start + p.count)
    const uv = vertices(face).map((i) => i / 2 - 2 * mesh.start)
    const material = { batch, uv }
    materials.set(face, material)
    return material
  }
  function sampleAt(face, density, x, y) {
    const v = verticesOn(density)
    const [a, b, c] = vertices(face)
    const weights = barycentric(v, a, b, c, x + 0.5, y + 0.5)
    const [r, u, w] = weights
    const band = toneBand(v[a + 3] * r + v[b + 3] * u + v[c + 3] * w)
    return { band, weights }
  }
  const bandAt = (face, density, x, y) => sampleAt(face, density, x, y).band
  // The first exact sample is a valid tracking point. Other exact samples
  // may have a different source even on the same face and lighting band.
  function winnerSources(x, y, density) {
    const q = y * n + x
    const id = primitive[sample.face[q]]
    const buffer = density === S ? grid : details[density]
    const width = n * density
    const start = (y * width + x) * density
    const groups = new Map()
    for (const offset of orders[density]) {
      const k = start + offset
      const face = buffer.faces[k]
      if (!face || primitive[face] !== id || buffer.rgba[k] !== sample.color[q]) continue
      const { band, weights } = sampleAt(face, density, k % width, Math.floor(k / width))
      const { batch, uv } = materialAt(face)
      const point = batch.sample?.source?.(...uv, ...weights)
      const texel = batch.sample ? point?.color : null
      const groupId = classify?.(batch, point)
      const key = texel + '/' + band + '/' + (groupId ?? '')
      if (!groups.has(key)) {
        const nearest = [offset % width, Math.floor(offset / width)]
        const group = { ...batch.source, texel, band, nearest, exact: 0, faces: new Set() }
        if (point) group.at = [point.x, point.y]
        if (classify) group.group = groupId
        groups.set(key, group)
      }
      const group = groups.get(key)
      group.exact++
      group.faces.add(face)
    }
    return Array.from(groups.values(), ({ faces, ...group }) => ({ ...group, faces: [...faces] }))
  }
  function pixel(x, y, tracked, inspect = true) {
    const k = y * n + x
    const face = sample.face[k],
      coverage = sample.cover[k]
    // Dense shading keeps the original primitive. If it misses every sample
    // the resolver used the coarse votes, so report those instead.
    function votes(buffer, s) {
      const faces = new Set(),
        contributors = new Set()
      let hits = 0,
        trackedHits = 0,
        trackedWinnerHits = 0
      for (let j = 0; j < s; j++)
        for (let i = 0; i < s; i++) {
          const q = (y * s + j) * n * s + x * s + i
          const f = buffer.faces[q]
          if (!f) continue
          faces.add(f)
          if (primitive[f] !== primitive[face]) continue
          hits++
          if (buffer.rgba[q] === sample.color[k]) contributors.add(f)
          if (f === tracked) {
            trackedHits++
            if (buffer.rgba[q] === sample.color[k]) trackedWinnerHits++
          }
        }
      return {
        grid: s,
        faceCount: faces.size,
        winnerFaces: contributors.size,
        hits,
        trackedHits,
        trackedWinnerHits,
      }
    }
    const density = refined?.[k]
    let stats = density && votes(details[density], density)
    if (!stats?.hits) stats = votes(grid, S)
    const result = { x, y, face, coverage, color: coverage >= 0.5 ? hex(sample.color[k]) : null, ...stats }
    if (inspect && explain) {
      result.votes = explain(views, x, y, bandAt)
      result.votes.sources = winnerSources(x, y, stats.grid)
      if (classify) result.votes.grouping = groupVotes(result.votes.sources)
    }
    return result
  }
  function origin(x, y, anchor) {
    const q = y * n + x
    const representative = sample.face[q]
    if (!representative) return { frame, status: 'empty', pixel: pixel(x, y, 0) }
    if (anchor === 'color' && sample.cover[q] < 0.5)
      return { frame, status: 'uncertain', reason: 'below-coverage', pixel: pixel(x, y, representative) }
    // A representative triangle need not supply the final shade. In color
    // mode follow a real sample that supplied it, on its actual voting grid.
    const density = anchor === 'geometry' ? S : pixel(x, y, representative, false).grid
    const buffer = density === S ? grid : details[density]
    const width = n * density
    const start = (y * width + x) * density
    const offset = orders[density].find((d) => {
      const f = buffer.faces[start + d]
      return anchor === 'geometry'
        ? f === representative
        : primitive[f] === primitive[representative] && buffer.rgba[start + d] === sample.color[q]
    })
    if (offset === undefined) throw Error('结果颜色没有对应到当前帧可见样本')
    return tap(start + offset, density)
  }
  function tap(k, density) {
    const width = n * density
    const face = (density === S ? grid : details[density]).faces[k]
    const sx = (k % width) + 0.5,
      sy = Math.floor(k / width) + 0.5
    const weights = barycentric(verticesOn(density), ...vertices(face), sx, sy)
    return project(face, weights, density, [sx, sy])
  }

  function project(face, weights, density, source) {
    const v = verticesOn(density)
    const [a, b, c] = vertices(face)
    const mix = (i) => weights[0] * v[a + i] + weights[1] * v[b + i] + weights[2] * v[c + i]
    const [x, y] = source ?? [mix(0), mix(1)]
    const result = { frame, face, position: [x / density, y / density] }
    if (source) {
      result.barycentric = weights
      result.density = density
    }
    if (!barycentric(v, a, b, c, x, y)) return { ...result, status: 'uncertain', reason: 'degenerate' }
    if (x < 0 || y < 0 || x >= density * n || y >= density * n) return { ...result, status: 'outside' }
    result.pixel = pixel(Math.floor(x / density), Math.floor(y / density), face)
    if (Math.min(...weights) <= 1e-9) return { ...result, status: 'uncertain', reason: 'edge' }
    const test = visibility(v, topology, primitive, face, x, y, mix(2))
    if (test.status !== 'visible') return { ...result, ...test }
    const { batch, uv } = materialAt(face)
    const band = toneBand(mix(3))
    const color = batch.sample ? batch.sample(...uv, ...weights, band) : batch.ramp[band]
    return { ...result, ...test, band, pointColor: hex(color) }
  }
  function scan(onCell) {
    return summarizeGroups(
      frame,
      n,
      sample,
      (x, y) => {
        const density = refined?.[y * n + x]
        if (density) {
          const sources = winnerSources(x, y, density)
          if (sources.length) return sources
        }
        return winnerSources(x, y, S)
      },
      onCell,
    )
  }
  return { origin, tap, project, scan }
}

// The earlier hover benchmark compensates only whole-pixel translation.
// Use it strictly for discovery on a single fitted rigid body. Visibility
// and projection then come from actual vertices, never from this heuristic.
function flashPoints(pass, fit, n, loop) {
  if (fit?.groups !== 1 || fit.coverage !== 1) throw Error('flashes 需要 aligned 和一个完全覆盖的刚体运动组')
  const frames = fit.tracks.map((_, t) => {
    pass.project(t)
    const { color, cover } = pass.raster(true)
    return color.map((c, k) => (cover[k] >= 0.5 ? c : 0))
  })
  const points = []
  const track = (t) => fit.tracks[t][0]
  const at = (t, x, y) => {
    const a = x + track(t).x,
      b = y + track(t).y
    return a < 0 || b < 0 || a >= n || b >= n ? 0 : frames[t][b * n + a]
  }
  for (const [t, colors] of frames.entries()) {
    const pair = neighbors(t + 1, frames.length, loop)
    if (pair.length !== 2) continue
    for (let k = 0; k < colors.length; k++) {
      if (!colors[k]) continue
      const x = k % n,
        y = Math.floor(k / n)
      const [a, c] = pair.map((f) => at(f - 1, x - track(t).x, y - track(t).y))
      if (
        a &&
        c &&
        colorDistance(a, c) <= 8 &&
        Math.min(colorDistance(a, colors[k]), colorDistance(c, colors[k])) >= 48
      )
        points.push({ frame: t + 1, x, y })
    }
  }
  return points
}

// Group targets by frame for one full raster per visit. Optional vote
// evidence adds two single-cell depth passes per reported pixel.
export function traceSurface(
  cache,
  camera,
  { size: n, points, loop, space = 'raw', anchor = 'geometry', votes = false, colorGroups, onCell },
) {
  if (!Number.isInteger(n) || n < 1) throw Error('size 必须是正整数')
  if (typeof loop !== 'boolean') throw Error('loop 必须显式指定 true 或 false')
  if (typeof votes !== 'boolean') throw Error('votes 应为 true 或 false')
  if (!['raw', 'aligned'].includes(space)) throw Error('space 只能是 raw 或 aligned')
  if (!['geometry', 'color'].includes(anchor)) throw Error('anchor 只能是 geometry 或 color')
  if (points && typeof points === 'object' && !Array.isArray(points) && 'visibility' in points) {
    if (Object.keys(points).length !== 1 || typeof points.visibility !== 'string' || !points.visibility)
      throw Error('visibility 需要单个来源标识')
    if (space !== 'aligned' || votes || colorGroups !== undefined || anchor !== 'geometry')
      throw Error('visibility 需要 aligned，不接受选色、投票或色组选项')
    return traceVisibility(cache, camera, fitRegions(cache, camera, n), n, S, points.visibility)
  }
  if (points === 'bands') {
    if (space !== 'aligned' || votes || colorGroups !== undefined || anchor !== 'geometry')
      throw Error('bands 需要 aligned，不接受选色、投票或色组选项')
    if (cache.layouts.some((l) => l.batches.some((b) => b.sample || !b.source?.tag)))
      throw Error('bands 需要带来源标识的无贴图网格')
  }
  const classify = colorGroups === undefined ? null : bindColorGroups(cache, colorGroups)
  if (points === 'groups') {
    if (!classify) throw Error('整段色组查询需要 colorGroups')
    if (votes) throw Error('整段色组查询不需要 votes，请按返回的位置单独查票')
  } else if (classify && !votes) throw Error('局部色组查询需要 votes: true')
  const aligned = space === 'aligned'
  const fit = aligned ? fitRegions(cache, camera, n) : null
  const pass = cacheRaster(cache, fit, camera, n, S)
  if (points === 'flashes') {
    points = flashPoints(pass, fit, n, loop)
    if (!points.length) return []
  }
  const { primitive } = primitiveMap(cache)
  const orders = { [S]: centerFirst(n, S), [2 * S]: centerFirst(n, 2 * S), [4 * S]: centerFirst(n, 4 * S) }
  if (points === 'bands') {
    return traceBands(cache.positions.length, n, S, loop, primitive, (t, inspect) => {
      pass.project(t)
      pass.raster(true, (views) => inspect(views, observeFrame(cache, n, primitive, orders, t + 1, views)))
    })
  }
  const explain = votes ? voteInspector(n, S, primitive, orders) : null
  if (points === 'groups') {
    const frames = []
    for (let t = 0; t < cache.positions.length; t++) {
      pass.project(t)
      pass.raster(aligned, (views) => {
        const view = observeFrame(cache, n, primitive, orders, t + 1, views, null, classify)
        frames.push(view.scan(onCell))
      })
    }
    return frames
  }
  const tasks = requests(points, n, cache.positions.length, loop)
  const results = tasks.map(() => ({ targets: [] }))
  function visit(groups, fn) {
    for (const [frame, group] of groups) {
      pass.project(frame - 1)
      pass.raster(aligned, (views) =>
        fn(observeFrame(cache, n, primitive, orders, frame, views, explain, classify), group),
      )
    }
  }
  const origins = new Map(),
    targets = new Map()
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(value)
  }
  tasks.forEach((p, i) => add(origins, p.frame, i))
  visit(origins, (view, indices) => {
    for (const i of indices) {
      const task = tasks[i]
      const source = view.origin(task.x, task.y, anchor)
      results[i].source = source
      if (source.status === 'visible') task.targets.forEach((frame, j) => add(targets, frame, { i, j }))
    }
  })
  visit(targets, (view, indices) => {
    for (const { i, j } of indices) {
      const { source, targets } = results[i]
      const point = view.project(source.face, source.barycentric, source.density)
      targets[j] = { ...point, adjacent: tasks[i].adjacent.includes(point.frame) }
    }
  })
  return results
}
