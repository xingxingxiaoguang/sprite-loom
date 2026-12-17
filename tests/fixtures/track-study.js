import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { runStudy } from './surface-study.js'
import { drawnIndices, projectedPoints, silhouette, integrate } from './silhouette.js'
import { maskStats } from './outline-metrics.js'
import { preservePaths } from './outline-path.js'
import { projectedSurface } from './outline-track.js'
import { auditTracks } from './track-audit.js'
import { compareTracks } from './track-placement.js'

const pair = (id) => ['shipsgl-' + id, 'Hover', 'Roll']
const pilot = [pair('striker'), pair('challenger')]
const holdout = [pair('zenith'), pair('bob')]
const validation = [
  ['adventurers-knight', 'Walking_A', 'Running_A'],
  ['animals-deer', 'Walk', 'Gallop'],
]

function evidence(cache, _camera, n) {
  const indices = drawnIndices(cache)
  return (_t, v) => {
    const points = projectedPoints(v)
    const segments = silhouette(points, indices)
    let surface
    return {
      segments,
      cover: v.automatic.cover.slice(),
      color: v.automatic.color.slice(),
      cells: new Map(),
      shifts: [],
      surface: () => (surface ??= projectedSurface(points, indices)),
    }
  }
}

const variants = ['base', 'bridge', 'local', 'tracked', 'seeds', 'replay']
function analyze({ id, clip, frames, poseAt, world, n, timeline }) {
  const start = performance.now()
  const report = { id, clip, shifts: [] }
  const pending = []
  let reference
  for (const [dx, dy] of [
    [0, 0],
    [0.125, 0],
    [-0.125, 0],
    [0, 0.125],
    [0, -0.125],
  ]) {
    const original = !dx && !dy
    const camera = world.camera.clone()
    camera.projectionMatrix.elements[12] += (2 * dx) / n
    camera.projectionMatrix.elements[13] -= (2 * dy) / n
    const passes = new Map()
    const rows = frames.map((f, i) => {
      const { cache, fit, t } = poseAt(i)
      let cover = f.cover
      if (!original) {
        if (!passes.has(cache)) passes.set(cache, cacheRaster(cache, fit, camera, n, 4))
        const pass = passes.get(cache)
        pass.project(t)
        cover = pass.raster(true).cover.slice()
      }
      const base = Uint8Array.from(cover, (v) => +(v >= 0.5))
      const { areas, total } = integrate(f.segments, n, dx, dy)
      assert.ok(Math.abs(areas.reduce((s, x) => s + x, 0) - total) < 1e-6)
      const segments = original
        ? f.segments
        : f.segments.map(([a, b, u, v]) => [a + dx, b + dy, u + dx, v + dy])
      const { mask: bridge, links: bridges } = preservePaths(base, areas, cover, segments, n)
      return { base, areas, segments, bridge, bridges, cover, surface: f.surface }
    })
    const result = compareTracks(rows, n, timeline.loop, dx, dy)
    const { counts, local, tracked, tracks } = result
    if (original) reference = result
    const fixed = compareTracks(rows, n, timeline.loop, dx, dy, reference)
    if (original) {
      report.counts = counts
      report.tracks = tracks
    }
    for (const [t, r] of rows.entries()) {
      const f = frames[t]
      r.local = local[t].mask
      r.tracked = tracked[t].mask
      r.seeds = fixed.tracked[t].mask
      r.replay = fixed.replay[t].mask
      if (!original) {
        f.shifts.push(Object.fromEntries(variants.map((k) => [k, r[k]])))
        continue
      }
      assert.deepEqual(r.seeds, r.tracked)
      assert.deepEqual(r.replay, r.tracked)
      Object.assign(f, r)
      f.edits = { bridge: [], local: [], tracked: [] }
      for (const k of Object.keys(f.edits)) {
        for (let q = 0; q < f.base.length; q++)
          if (f[k][q] !== f.base[q]) {
            assert.ok(!f.base[q] && f.cover[q] > 0 && f.color[q] >>> 24 === 255)
            f.edits[k].push([q, f.color[q]])
            f.cells.set(q, [q, f.areas[q], f.cover[q] * 16])
          }
      }
      f.edits.seeds = f.edits.replay = f.edits.tracked
      pending.push({
        lines: tracked[t].lines,
        local: local[t].lines,
        bridges: r.bridges,
        cells: [...f.cells.values()],
      })
    }
    if (!original) {
      const scores = {}
      for (const v of variants) {
        const { flips, newFlips, parts } = maskStats(
          rows.map((r) => ({ ...r, edits: {}, shifts: [] })),
          v,
          n,
          timeline.loop,
        )
        scores[v] = { flips, newFlips, parts }
      }
      report.shifts.push({ dx, dy, counts, scores })
    }
  }
  report.motion = auditTracks(frames, reference.tracks, n, timeline.loop)
  report.decisions = pending
  for (const k of variants) report[k] = maskStats(frames, k, n, timeline.loop)
  for (const k of ['local', 'tracked']) {
    assert.equal(report[k].holes, report.base.holes)
    assert.equal(report[k].newFlips, 0)
    assert.equal(report[k].removed, 0)
  }
  return {
    report,
    pending,
    edits: frames.map(({ edits: { bridge, local, tracked } }) => ({ bridge, local, tracked })),
    solveMs: performance.now() - start,
  }
}
function finish(results) {
  for (const { view, pending } of results) view.geometry = pending
}
await runStudy({
  name: 'outline-tracks',
  panel: new URL('./track-panel.html', import.meta.url),
  variant: 'tracked',
  pilot,
  holdout,
  validation,
  evidence,
  analyze,
  finish,
})
