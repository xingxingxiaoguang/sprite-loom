// Check trace against a rigid world-space translation at the same screen phase.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { makeScene } from '../../src/bake.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { project } from './stroke-project.js'
const n = 128
const sourceDir = process.argv[2]
if (!sourceDir) throw Error('需要 eye-study.js 输出目录')
const dir = mkdtempSync('assets/runs/visibility-')
console.log(dir)
const read = (path) => JSON.parse(readFileSync(path))
const control = project('womgl-witch', ['idle', 'hit'], dir + '/witch', { idle: 'Idle', hit: 'HitRecieve' })
function translated(cache, camera, traces) {
  const m = camera.matrixWorld.elements
  const scale = (camera.right - camera.left) / (camera.zoom * n)
  const positions = cache.positions.map((v, t) => {
    const { dx, dy } = traces[t].shift
    const offset = [0, 1, 2].map((i) => (m[i] * dx - m[4 + i] * dy) * scale)
    return Float64Array.from(v, (x, i) => x + offset[i % 3])
  })
  return { ...cache, positions }
}

// A tile is sampled at 16x16 only on the cells intersecting the target bounds.
function count({ grid, tile, data, delta }, ids, tag, dense) {
  let low = 0,
    high = 0
  for (let k = 0; k < grid.faces.length; k++) if (grid.faces[k] && grid.tags[k] === tag) low++
  if (!dense) return [low]
  const bounds = [0, 1].map((axis) => {
    const p = ids.map((i) => data[4 * i + axis] + (delta?.[2 * i + axis] ?? 0))
    return [Math.max(0, Math.floor(Math.min(...p))), Math.min(n - 1, Math.floor(Math.max(...p)))]
  })
  const [[x0, x1], [y0, y1]] = bounds
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const g = tile(x, y, 16)
      for (let k = 0; k < 256; k++) if (g.faces[k] && g.tags[k] === tag) high++
    }
  return [low, high]
}
async function measure({ source, framing }, clip, tag) {
  const job = { source, framing, clip, size: n, loop: false, space: 'aligned', points: { visibility: tag } }
  const result = JSON.parse(
    execFileSync(process.execPath, ['scripts/cli/spriteloom.js', 'trace', '-'], {
      input: JSON.stringify(job),
    }),
  )
  const rows = result.traces
  const mixed = rows.filter((r) => r.status === 'mixed').length
  if (mixed) {
    console.log(source, clip, tag, 'mixed', mixed)
    return
  }
  const { options } = await resolveInput(job, process.cwd())
  const w = await makeScene({ ...options, framing, size: n, frames: 24, loop: false, details: 'scan' })
  const c = captureGeometry(w, 24),
    fit = fitRegions(c, w.camera, n),
    ids = new Set()
  for (const l of c.layouts)
    for (const b of l.batches)
      for (let j = b.start; j < b.start + b.count; j += 3)
        if (b.source.tag(j) === tag) for (let i = j; i < j + 3; i++) ids.add(l.start + (l.index?.[i] ?? i))
  assert.ok(ids.size)
  const vertices = [...ids]
  const variants = {
    raw: cacheRaster(c, null, w.camera, n, 4),
    aligned: cacheRaster(c, fit, w.camera, n, 4),
    together: cacheRaster(translated(c, w.camera, rows), null, w.camera, n, 4),
  }
  for (const [t, r] of rows.entries()) {
    const total = (items) => items.reduce((s, item) => s + item.samples, 0)
    assert.equal(r.together - total(r.lostTo) + total(r.gainedFrom), r.aligned)
    const lost = r.raw > 0 && r.aligned === 0
    let projected
    for (const [key, pass] of Object.entries(variants)) {
      pass.project(t)
      pass.raster(true, (view) => {
        if (key === 'aligned') {
          projected = vertices.map((v) =>
            [0, 1, 2].map((a) => view.data[4 * v + a] + (a === 2 ? 0 : view.delta[2 * v + a])),
          )
        }
        if (key === 'together') {
          for (const [i, v] of vertices.entries())
            for (const a of [0, 1, 2]) assert.ok(Math.abs(view.data[4 * v + a] - projected[i][a]) < 1e-9)
        }
        const [low, high] = count(view, vertices, tag, lost)
        assert.equal(r[key], low)
        if (lost) (r.dense ??= {})[key] = high
      })
    }
  }
  const removed = rows.filter((r) => r.dense)
  const sum = (k) => rows.reduce((s, r) => s + r[k].reduce((a, x) => a + x.samples, 0), 0)
  console.log(
    source,
    clip,
    tag,
    'lost / gained',
    sum('lostTo'),
    sum('gainedFrom'),
    'disappeared',
    removed.map((r) => [
      r.frame,
      r.raw,
      r.aligned,
      r.together,
      r.dense.raw,
      r.dense.aligned,
      r.dense.together,
    ]),
  )
  writeFileSync(
    dir + '/' + source.slice(8) + '-' + clip + '-' + tag.replaceAll('/', '-') + '.json',
    JSON.stringify(result),
  )
}
for (const [name, tags] of [
  ['punk', ['2/4/1', '2/4/0']],
  ['formal', ['0/1/3', '0/1/1']],
  ['scifi', ['2/2/1', '2/2/0']],
]) {
  const job = read(sourceDir + '/womgl-' + name + '/author/project.json')
  for (const { clip } of job.actions) for (const tag of tags) await measure(job, clip, tag)
}
await measure(control, 'HitRecieve', '2/2/0')
