import { preservePaths } from './outline-path.js'
import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { runStudy } from './surface-study.js'
import { pilot } from './region-analysis.js'
import { outlineProjector, integrate } from './silhouette.js'
import { maskStats } from './outline-metrics.js'

const holdout = [
  ['adventurers-barbarian', 'Walking_A', 'Running_A'],
  ['shipsgl-challenger', 'Hover', 'Roll'],
]
function masks(cover, areas) {
  return {
    base: Uint8Array.from(cover, (v) => +(v >= 0.5)),
    strict: Uint8Array.from(cover, (v) => +(v > 0.5)),
    area: Uint8Array.from(areas, (v) => +(v >= 0.5 - 1e-10)),
  }
}
function evidence(cache, _camera, n) {
  const projectedOutline = outlineProjector(cache)
  return (t, views) => {
    const segments = projectedOutline(views)
    const { areas, total } = integrate(segments, n)
    const sum = areas.reduce((s, v) => s + v, 0)
    assert.ok(Math.abs(total - sum) < 1e-6, '轮廓超出画面或面积不守恒 ' + [t + 1, total, sum])
    const { cover, color } = views.automatic
    const mask = masks(cover, areas)
    const { mask: path, links } = preservePaths(mask.area, areas, cover, segments, n)
    mask.path = path
    const bridge = preservePaths(mask.base, areas, cover, segments, n)
    mask.bridge = bridge.mask
    const edits = { strict: [], area: [], path: [], bridge: [] },
      cells = new Map()
    let miss = 0,
      missArea = 0,
      ties = 0,
      removedTies = 0,
      maximum = 0
    const missed = [],
      changed = [],
      hits = new Uint16Array(n * n)
    for (let q = 0; q < n * n; q++) {
      if (areas[q] > 1e-8 && !cover[q]) {
        miss++
        missArea += areas[q]
        missed.push(q)
        maximum = Math.max(maximum, areas[q])
      }
      if (cover[q] === 0.5) {
        ties++
        if (!mask.area[q]) removedTies++
      }
      for (const k of ['strict', 'area', 'path', 'bridge'])
        if (mask[k][q] !== mask.base[q]) {
          if (k === 'bridge') assert.ok(!mask.base[q] && mask.bridge[q])
          if (mask[k][q]) assert.ok(cover[q] > 0 && color[q] >>> 24 === 255, '新增格没有原位可见票')
          edits[k].push([q, mask[k][q] ? color[q] : 0])
          if (k === 'area') changed.push(q)
        }
      if (cover[q] === 1) hits[q] = 65535
      else if (cover[q]) {
        const x = q % n,
          y = Math.floor(q / n)
        for (let i = 0; i < 16; i++)
          if (views.grid.faces[(4 * y + (i >> 2)) * 4 * n + 4 * x + (i % 4)]) hits[q] |= 1 << i
        assert.equal(hits[q].toString(2).split('1').length - 1, 16 * cover[q])
      }
      if (
        (areas[q] > 1e-8 && areas[q] < 1 - 1e-8) ||
        mask.area[q] !== mask.base[q] ||
        mask.bridge[q] !== mask.base[q]
      )
        cells.set(q, [q, areas[q], hits[q]])
    }
    // An independent depth-tested raster at the largest missed and
    // most disputed cells. It never supplies coverage to a candidate.
    const rank = (q) => Math.abs(cover[q] - areas[q])
    const sample = [
      ...new Set([
        ...missed.sort((a, b) => rank(b) - rank(a)).slice(0, 1),
        ...changed.sort((a, b) => rank(b) - rank(a)).slice(0, 2),
      ]),
    ]
    let worst = 0
    for (const q of sample) {
      const { faces } = views.tile(q % n, Math.floor(q / n), 128)
      const dense = faces.reduce((s, k) => s + Number(k !== 0), 0) / faces.length
      worst = Math.max(worst, Math.abs(areas[q] - dense))
      assert.ok(Math.abs(areas[q] - dense) < 2 / 128, '密采不符 ' + [t + 1, q, areas[q], dense])
    }
    return {
      ...mask,
      bridges: bridge.links,
      links,
      areas,
      total,
      segments,
      cells,
      hits,
      edits,
      miss,
      missArea,
      ties,
      removedTies,
      maximum,
      worst,
      checks: sample.length,
      shifts: [],
    }
  }
}
function analyze({ id, clip, frames, world, poseAt, n, timeline }) {
  const start = performance.now()
  let drift = 0
  for (const index of [0, 6, 12, 18]) {
    const { cache, fit, t } = poseAt(index),
      f = frames[index]
    for (const [dx, dy] of [
      [0, 0],
      [0.125, 0],
      [-0.125, 0],
      [0, 0.125],
      [0, -0.125],
    ]) {
      const camera = world.camera.clone()
      camera.projectionMatrix.elements[12] += (2 * dx) / n
      camera.projectionMatrix.elements[13] -= (2 * dy) / n
      const pass = cacheRaster(cache, fit, camera, n, 4)
      pass.project(t)
      pass.raster(true, (v) => {
        const { areas, total } = integrate(f.segments, n, dx, dy)
        drift = Math.max(drift, Math.abs(total - f.total), Math.abs(total - areas.reduce((s, x) => s + x, 0)))
        const shifted = masks(v.automatic.cover, areas)
        if (!dx && !dy) assert.deepEqual(shifted.base, f.base)
        else {
          const moved = f.segments.map(([x, y, r, s]) => [x + dx, y + dy, r + dx, s + dy])
          shifted.path = preservePaths(shifted.area, areas, v.automatic.cover, moved, n).mask
          shifted.bridge = preservePaths(shifted.base, areas, v.automatic.cover, moved, n).mask
          f.shifts.push(shifted)
        }
      })
    }
  }
  assert.ok(drift < 1e-6, '微移面积不守恒 ' + drift)
  const report = { id, clip, drift }
  for (const k of ['total', 'ties', 'removedTies', 'miss', 'missArea', 'checks'])
    report[k] = frames.reduce((s, f) => s + f[k], 0)
  for (const k of ['maximum', 'worst']) report[k] = Math.max(...frames.map((f) => f[k]))
  report.links = frames.map((f) => f.links)
  report.bridges = frames.map((f) => f.bridges)
  report.examples = frames.map(() => ({ singles: [], turns: [] }))
  for (const k of ['base', 'strict', 'area', 'path', 'bridge'])
    report[k] = maskStats(frames, k, n, timeline.loop, k === 'bridge' ? report.examples : null)
  for (const [from, to, paths] of [
    ['base', 'bridge', report.bridges],
    ['area', 'path', report.links],
  ]) {
    assert.equal(report[to].parts, report[from].parts - paths.flat().length)
    assert.equal(report[to].holes, report[from].holes)
    assert.equal(
      report[to].pixels - report[from].pixels,
      paths.flat().reduce((s, l) => s + l.cells.length, 0),
    )
  }
  for (const [t, { singles, turns }] of report.examples.entries()) {
    const f = frames[t]
    for (const q of [...singles, ...turns.map((s) => s.q)]) f.cells.set(q, [q, f.areas[q], f.hits[q]])
  }
  const pending = frames.map((f, t) => ({
    ...report.examples[t],
    links: f.links,
    bridges: f.bridges,
    cells: [...f.cells.values()].map(([q, v, bits]) => [q, Number(v.toFixed(10)), bits]),
    lines: f.segments.map((s) => s.map((v) => Math.round(v * 10000))),
  }))
  return { report, pending, solveMs: performance.now() - start, edits: frames.map((f) => f.edits) }
}
function finish(results) {
  for (const { view, pending } of results) view.geometry = pending
}
await runStudy({
  name: 'silhouette',
  panel: new URL('./outline-panel.html', import.meta.url),
  variant: 'bridge',
  pilot,
  holdout,
  evidence,
  analyze,
  finish,
})
