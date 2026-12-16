// Read-only benchmark for the solid eye sources in visibility-study.js.
// Work in screen space before vertex snapping. Orthographic depth is affine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'

const det = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (v - y) * (a - x)
function area(poly) {
  let sum = 0
  for (let i = 2; i < poly.length; i++) sum += det(poly[0], poly[i - 1], poly[i])
  return Math.abs(sum) / 2
}

function triangle(vertices, tag, order) {
  const [a, b, c] = vertices
  const d = det(a, b, c)
  if (Math.abs(d) < 1e-12) return
  const z = (p) => a[2] + ((b[2] - a[2]) * det(a, p, c) + (c[2] - a[2]) * det(a, b, p)) / d
  const edges = vertices.map((u, i) => (p) => Math.sign(d) * det(u, vertices[(i + 1) % 3], p))
  return { vertices, tag, order, z, edges }
}

// Partition a convex polygon. Keep each outside piece as soon as it fails
// one half-plane. Discard only the final intersection with the occluder.
function subtract(poly, tests) {
  const rest = []
  for (const test of tests) {
    const inside = [],
      outside = []
    let a = poly.at(-1),
      u = test(a)
    for (const b of poly) {
      const v = test(b)
      if (u < 0 !== v < 0) {
        const t = u / (u - v)
        const cut = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        inside.push(cut)
        outside.push(cut)
      }
      if (v < 0) outside.push(b)
      else inside.push(b)
      a = b
      u = v
    }
    if (area(inside) < 1e-14) return [...rest, poly]
    if (area(outside) >= 1e-14) rest.push(outside)
    poly = inside
  }
  return rest
}

function visible(triangles, tag) {
  return triangles
    .filter((f) => f.tag === tag)
    .flatMap((f) => {
      let parts = [f.vertices]
      for (const g of triangles) {
        if (!parts.length) break
        if (g === f) continue
        // Also compare faces of the target against one another. Draw order
        // resolves depth ties. This is not the production snapped z-buffer.
        const tie = g.order < f.order ? 1e-12 : -1e-12
        const front = (p) => g.z(p) - f.z(p) + tie
        if ([...g.edges, front].some((test) => f.vertices.every((p) => test(p) < 0))) continue
        parts = parts.flatMap((p) => subtract(p, [...g.edges, front]))
      }
      return parts
    })
}
const total = (parts) => parts.reduce((s, p) => s + area(p), 0)
const near = (a, b, limit = 1e-8) => assert.ok(Math.abs(a - b) <= limit, a + ' vs ' + b)
const base = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
]
for (const [z, expected, tag] of [
  [() => 1, 0],
  [() => -1, 0.5],
  [(x) => x - 0.5, 0.375],
  [(x) => 0.999 - x, 0.0000005],
  [() => 0, 0.5, 'eye'],
]) {
  const cover = base.map(([x, y]) => [x, y, z(x)]).reverse()
  near(total(visible([triangle(base, 'eye', 0), triangle(cover, tag, 1)], 'eye')), expected)
}
if (process.argv.includes('--synthetic')) process.exit(0)

const n = 128
function framing(source) {
  const job = JSON.parse(readFileSync('jobs/native-size.json'))
  job.source = source
  job.actions.length = 2
  const check = () =>
    JSON.parse(
      execFileSync(process.execPath, ['scripts/cli/spriteloom.js', 'project', '-'], {
        input: JSON.stringify(job),
      }),
    )
  const view = check()
  job.pixelsPerUnit = (90 * view.pixelsPerUnit) / view.views[0].projected[0].first[1]
  return check().framing
}

function inspect(faces, tag, { data, delta, grid, tile }) {
  const ids = faces.filter((f) => f.tag === tag).flatMap((f) => f.ids)
  assert.ok(ids.length)
  const shift = [delta[2 * ids[0]], delta[2 * ids[0] + 1]]
  for (const i of ids) for (const a of [0, 1]) assert.equal(delta[2 * i + a], shift[a])
  const bounds = [0, 1].map((a) => {
    const v = ids.map((i) => data[4 * i + a] + shift[a])
    assert.ok(Math.min(...v) > 1 && Math.max(...v) < n - 1)
    return [Math.floor(Math.min(...v)), Math.floor(Math.max(...v))]
  })
  function project(mode) {
    // Compare the unsnapped coordinates. An entire-frame translation should
    // preserve area, even when different grid points land in the eye.
    const triangles = []
    for (const [order, f] of faces.entries()) {
      const points = f.ids.map((i) => {
        const xy = [0, 1].map(
          (a) => data[4 * i + a] + (mode === 'raw' ? 0 : mode === 'together' ? shift[a] : delta[2 * i + a]),
        )
        return [...xy, data[4 * i + 2]]
      })
      if (
        bounds.some(([lo, hi], a) => points.every((p) => p[a] < lo - 1) || points.every((p) => p[a] > hi + 2))
      )
        continue
      const tri = triangle(points, f.tag, order)
      if (tri) triangles.push(tri)
    }
    return visible(triangles, tag)
  }
  const raw = project('raw'),
    aligned = project('aligned'),
    together = project('together')
  near(total(raw), total(together))
  const samples = (d) => {
    if (d === 4) return count(grid, tag)
    let sum = 0
    for (let x = bounds[0][0]; x <= bounds[0][1]; x++)
      for (let y = bounds[1][0]; y <= bounds[1][1]; y++) sum += count(tile(x, y, d), tag)
    return sum
  }
  const counts = [4, 16, 128].map(samples)
  near(total(aligned), counts[2] / 128 ** 2, 0.01)
  return {
    counts,
    raw: total(raw),
    aligned: total(aligned),
    together: total(together),
    ...(process.argv.includes('--regions') && { polygons: { raw, aligned, together } }),
  }
}

function count(g, tag) {
  let sum = 0
  for (let k = 0; k < g.faces.length; k++) if (g.faces[k] && g.tags[k] === tag) sum++
  return sum
}

const rows = []
for (const [name, tags, clips] of [
  ['scifi', ['2/2/0', '2/2/1'], ['HitRecieve', 'Interact']],
  ['formal', ['0/1/1', '0/1/3'], ['Punch_Right', 'Wave']],
  ['punk', ['2/4/0', '2/4/1'], ['Interact', 'Kick_Left']],
]) {
  const source = 'library:womgl-' + name,
    frame = framing(source)
  for (const clip of clips) {
    const { options } = await resolveInput({ source, clip }, process.cwd())
    const w = await makeScene({
      ...options,
      size: n,
      frames: 24,
      framing: frame,
      loop: false,
      details: 'scan',
    })
    const cache = captureGeometry(w, 24),
      fit = fitRegions(cache, w.camera, n)
    const faces = []
    for (const l of cache.layouts)
      for (const b of l.batches) {
        assert.ok(!b.sample)
        for (let i = b.start; i < b.start + b.count; i += 3)
          faces.push({
            tag: b.source.tag(i),
            ids: [i, i + 1, i + 2].map((j) => l.start + (l.index?.[j] ?? j)),
          })
      }
    const pass = cacheRaster(cache, fit, w.camera, n, 4)
    const raw = cacheRaster(cache, null, w.camera, n, 4)
    for (let t = 0; t < 24; t++) {
      pass.project(t)
      pass.raster(true, (obs) => {
        const missing = tags.filter((tag) => !count(obs.grid, tag))
        if (!missing.length) return
        raw.project(t)
        raw.raster(true, ({ grid }) => {
          for (const tag of missing) {
            const raw4 = count(grid, tag)
            if (raw4) rows.push({ name, clip, frame: t + 1, tag, raw4, ...inspect(faces, tag, obs) })
          }
        })
      })
    }
  }
}
assert.equal(rows.length, 20, 'Check the library, source tags and 90 px framing against visibility.md')
console.log(JSON.stringify(rows, null, process.argv.includes('--regions') ? 0 : 2))
