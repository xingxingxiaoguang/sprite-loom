import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { runStudy } from './surface-study.js'
import { drawnIndices, projectedPoints, silhouette, integrate } from './silhouette.js'
import { maskStats } from './outline-metrics.js'
import { preservePaths } from './outline-path.js'
import { projectedSurface } from './outline-track.js'
import { auditTracks } from './track-audit.js'
import { compareTracks } from './track-placement.js'
import { inspectOmissions, probeOmissions } from './track-extension.js'
import { compose } from './track-composition.js'
import { turnsOnSurface } from './surface-rules.js'

const args = process.argv.slice(2)
const combine = args[0] === '--compose'
const dual = combine || args[0] === '--dual'
if (dual) args.shift()
const extra = dual ? ['restricted', 'dual'] : []
if (combine) extra.push('combined')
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

const drawn = ['bridge', 'local', 'tracked', ...extra]
const variants = ['base', ...drawn, ...(dual ? [] : ['seeds', 'replay'])]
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
    const result = compareTracks(rows, n, timeline.loop, dx, dy, { dual })
    const { counts, local, tracked, tracks } = result
    if (original) reference = result
    const fixed = dual ? null : compareTracks(rows, n, timeline.loop, dx, dy, { fixed: reference })
    const omitted =
      dual && (original || combine) ? probeOmissions(rows, result, timeline.loop, n, !original) : null
    if (combine) {
      const merged = compose(rows, result.dual, result.rules, omitted, n, timeline.loop)
      result.combined = merged.masks.map((mask) => ({ mask }))
      if (original) report.selected = merged.selected
    }
    if (original) {
      if (dual) report.omitted = omitted
      report.counts = counts
      report.tracks = tracks
    }
    for (const [t, r] of rows.entries()) {
      const f = frames[t]
      r.local = local[t].mask
      r.tracked = tracked[t].mask
      if (dual) {
        for (const k of extra) r[k] = result[k][t].mask
      } else {
        r.seeds = fixed.tracked[t].mask
        r.replay = fixed.replay[t].mask
      }
      if (!original) {
        f.shifts.push(Object.fromEntries(variants.map((k) => [k, r[k]])))
        continue
      }
      if (!dual) {
        assert.deepEqual(r.seeds, r.tracked)
        assert.deepEqual(r.replay, r.tracked)
      }
      Object.assign(f, r)
      f.edits = Object.fromEntries(drawn.map((k) => [k, []]))
      for (const k of Object.keys(f.edits)) {
        for (let q = 0; q < f.base.length; q++)
          if (f[k][q] !== f.base[q]) {
            assert.ok(!f.base[q] && f.cover[q] > 0 && f.color[q] >>> 24 === 255)
            f.edits[k].push([q, f.color[q]])
            f.cells.set(q, [q, f.areas[q], f.cover[q] * 16])
          }
      }
      if (!dual) f.edits.seeds = f.edits.replay = f.edits.tracked
      pending.push({
        lines: tracked[t].lines,
        ...(dual
          ? {
              dual: result.dual[t].lines,
              restricted: result.restricted[t].lines,
              conflicts: result.rules[t].filter((rule) =>
                turnsOnSurface(
                  tracked[(t + rows.length - 1) % rows.length].mask,
                  tracked[t].mask,
                  tracked[(t + 1) % rows.length].mask,
                  rule,
                ),
              ),
            }
          : {}),
        local: local[t].lines,
        bridges: r.bridges,
        cells: [...f.cells.values()],
      })
    }
    if (!original) {
      const scores = {}
      const shifted = rows.map((r) => ({ ...r, edits: {}, shifts: [] }))
      const audit = dual ? auditTracks(rows, tracks, n, timeline.loop, extra, dx, dy) : null
      for (const v of variants) {
        const { flips, newFlips, parts } = maskStats(shifted, v, n, timeline.loop)
        scores[v] = { flips, newFlips, parts }
        if (extra.includes(v)) {
          assert.equal(newFlips, 0)
          assert.equal(audit[v].newTurns, 0)
        }
      }
      report.shifts.push({ dx, dy, counts, scores, ...(audit ? { audit } : {}) })
    }
  }
  const auditCells = []
  const inspect = dual ? (ids, cells) => auditCells.push(cells.map((q, i) => ids[i] * n * n + q)) : undefined
  report.motion = auditTracks(frames, reference.tracks, n, timeline.loop, extra, 0, 0, inspect)
  if (dual) inspectOmissions(frames, report.omitted, timeline.loop, n, auditCells)
  report.decisions = pending
  for (const k of variants) report[k] = maskStats(frames, k, n, timeline.loop)
  for (const k of extra) assert.equal(report.motion[k].newTurns, 0)
  if (dual) {
    if (combine)
      assert.equal(
        report.combined.parts,
        report.dual.parts - report.selected.reduce((s, v) => s + v.joins, 0),
      )
    assert.ok(report.dual.parts <= report.restricted.parts)
    assert.ok(report.dual.parts >= report.tracked.parts)
    assert.ok(report.restricted.parts >= report.local.parts)
  }
  for (const k of ['local', 'tracked', ...extra]) {
    assert.equal(report[k].holes, report.base.holes)
    assert.equal(report[k].newFlips, 0)
    assert.equal(report[k].removed, 0)
  }
  return {
    report,
    pending,
    edits: frames.map(({ edits }) => Object.fromEntries(drawn.map((k) => [k, edits[k]]))),
    solveMs: performance.now() - start,
  }
}
function finish(results) {
  for (const { view, pending, report } of results) {
    view.geometry = pending
    if (dual) view.omitted = report.omitted
  }
}
await runStudy({
  name: combine ? 'dual-tracks-compose' : dual ? 'dual-tracks' : 'outline-tracks',
  args,
  panel: new URL(dual ? './dual-panel.html' : './track-panel.html', import.meta.url),
  variant: combine ? 'combined' : dual ? 'dual' : 'tracked',
  pilot,
  holdout,
  validation,
  evidence,
  analyze,
  finish,
})
