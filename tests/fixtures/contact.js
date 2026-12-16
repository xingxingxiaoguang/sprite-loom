// Research only. Recheck the depth decision at contact with a named support.
// Never deform the output mesh or reproject colors from another pose.
import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap, resolvePixels } from '../../src/pipeline/render/resolve.js'

function geometry(cache, targets, support) {
  const groups = new Map([...targets, support].map((name) => [name, new Set()]))
  assert.equal(groups.size, targets.length + 1)
  const other = new Set()
  for (const l of cache.layouts)
    for (const b of l.batches) {
      assert.ok(!b.sample && b.source?.tag)
      for (let j = b.start; j < b.start + b.count; j += 3) {
        const ids = groups.get(b.source.tag(j)) ?? other
        for (let i = j; i < j + 3; i++) ids.add(l.start + (l.index?.[i] ?? i))
      }
    }
  for (const set of groups.values()) assert.ok(set.size)
  const ink = new Set(targets.flatMap((k) => [...groups.get(k)]))
  const surface = groups.get(support)
  for (const i of surface) assert.ok(!ink.has(i) && !other.has(i))
  return { ink, surface }
}

function commonShift(fit, track, ink) {
  let shared
  for (const i of ink) {
    const p = track[fit.ids[i]],
      dx = fit.weights[i] * p.dx,
      dy = fit.weights[i] * p.dy
    if (!shared) shared = { dx, dy }
    else if (dx !== shared.dx || dy !== shared.dy) return null
  }
  return shared
}

function passes(cache, fit, camera, n, targets, support) {
  const { ink, surface } = geometry(cache, targets, support)
  const shifts = fit.tracks.map((track) => commonShift(fit, track, ink))
  const ids = Uint32Array.from(fit.ids),
    weights = fit.weights.slice()
  for (const v of surface) {
    ids[v] = fit.tracks[0].length
    weights[v] = 1
  }
  const tracks = fit.tracks.map((track, t) => [...track, shifts[t]])
  return {
    shifts,
    base: cacheRaster(cache, fit, camera, n, 4),
    moved: cacheRaster(cache, { ...fit, ids, weights, tracks }, camera, n, 4),
    uniform: cacheRaster(
      cache,
      {
        ...fit,
        ids: new Uint32Array(cache.count),
        weights: new Float32Array(cache.count).fill(1),
        tracks: shifts.map((p) => [p]),
      },
      camera,
      n,
      4,
    ),
  }
}

const fields = ['faces', 'tags', 'rgba', 'depth', 'bands']
function gridLike(g) {
  return Object.fromEntries(fields.map((k) => [k, g[k].slice()]))
}
function copyTap(dest, src, k) {
  for (const field of fields) dest[field][k] = src[field][k]
}
function foreign({ grid, automatic: s }, primitive, allowed, q, k) {
  return (
    grid.faces[k] &&
    primitive[grid.faces[k]] === primitive[s.face[q]] &&
    grid.rgba[k] === s.color[q] &&
    !allowed.has(grid.tags[k])
  )
}

export function contactPass(cache, fit, camera, n, targets, support) {
  const p = passes(cache, fit, camera, n, targets, support)
  const map = primitiveMap(cache),
    resolve = resolvePixels(n, 4, map, fit.faces)
  const ink = new Set(targets),
    allowed = new Set([...targets, support])
  return (t, inspect) => {
    p.base.project(t)
    p.base.raster(true, (base) => {
      if (!p.shifts[t]) {
        inspect({ base, local: base, stats: { status: 'mixed' } })
        return
      }
      p.moved.project(t)
      p.uniform.project(t)
      p.moved.raster(true, ({ grid: m }) =>
        p.uniform.raster(true, (uniform) => {
          const a = base.grid,
            b = uniform.grid
          const grid = gridLike(a),
            changed = new Map()
          const stats = { status: 'compared', conflicts: 0, blocked: 0, gained: 0, returned: 0 }
          for (let k = 0; k < a.faces.length; k++) {
            if (!a.faces[k] || !b.faces[k] || a.faces[k] === b.faces[k]) continue
            const add = a.tags[k] === support && ink.has(b.tags[k])
            if (!add && !(ink.has(a.tags[k]) && b.tags[k] === support)) continue
            if (m.faces[k] !== b.faces[k]) {
              stats.conflicts++
              continue
            }
            copyTap(grid, m, k)
            const q = Math.floor(k / (16 * n)) * n + Math.floor((k % (4 * n)) / 4)
            if (!changed.has(q)) changed.set(q, [])
            changed.get(q).push(k)
          }
          const local = { grid, automatic: resolve(grid) },
            s = local.automatic
          for (const [q, indices] of changed) {
            const start = 16 * n * Math.floor(q / n) + 4 * (q % n)
            let blocked = false
            for (let j = 0; j < 16; j++) {
              const k = start + 4 * n * (j >> 2) + (j % 4)
              if (
                foreign(base, map.primitive, allowed, q, k) ||
                foreign(local, map.primitive, allowed, q, k)
              ) {
                blocked = true
                break
              }
            }
            if (blocked) {
              stats.blocked += indices.length
              for (const k of indices) copyTap(grid, a, k)
              for (const key of ['face', 'color', 'owner']) s[key][q] = base.automatic[key][q]
            } else for (const k of indices) stats[ink.has(grid.tags[k]) ? 'gained' : 'returned']++
          }
          inspect({ base, local, uniform, stats })
        }),
      )
    })
  }
}
