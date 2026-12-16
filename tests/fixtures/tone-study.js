import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { runStudy } from './surface-study.js'
import { toneEvidence, selectTones } from './tone-selection.js'

const pilot = [
  ['womgl-adventurer-4', 'Walk', 'Punch_Right'],
  ['adventurers-mage', 'Walking_A', 'Running_A'],
  ['animals-fox', 'Walk', 'Gallop'],
  ['shipsgl-striker', 'Hover', 'Roll'],
]
const holdout = [
  ['mechgl-leela', 'Dance', 'Jump'],
  ['skeletons-skeleton-warrior', 'Skeletons_Awaken_Standing', 'Taunt'],
  ['animals-stag', 'Eating', 'Gallop_Jump'],
  ['flyinggl-dragon', 'Flying_Idle', 'Fast_Flying'],
]

const validation = [
  ['biggl-yeti', 'Duck', 'Wave'],
  ['blobgl-cat', 'Bite_Front', 'Dance'],
  ['flyinggl-pigeon', 'Headbutt', 'HitReact'],
  ['mechgl-george', 'Hello', 'Pickup'],
]
const pixel = (c, n) => [c.t + 1, c.q % n, Math.floor(c.q / n)]
const reversal = (a, b, c) => a === c && a !== b
function measure(frames, n, { edits, links, candidates, lit }, key, images) {
  const changes = edits.map((row) => new Map(row[key] ?? []))
  const tint = (c) => changes[c.t].get(c.q) ?? c.color
  const r = {
    changed: 0,
    changedFrames: 0,
    brighter: 0,
    darker: 0,
    turnEdits: 0,
    splitLinks: 0,
    boundaries: 0,
    triples: 0,
    flips: 0,
    added: [],
    removed: [],
    first: null,
  }
  for (const [t, f] of frames.entries()) {
    if (changes[t].size) r.changedFrames++
    if (images) {
      const next = images[t].slice()
      for (const [q, color] of changes[t]) {
        assert.equal(next[q] >>> 24, 255)
        assert.equal(color >>> 24, 255)
        next[q] = color
      }
      assert.deepEqual(new Set(next), new Set(images[t]))
    }
    for (const [q, b] of f.cells) {
      const y = tint(b)
      if (y !== b.color) {
        assert.ok(candidates.has(b) && b.max - b.min === 1)
        assert.ok(b.taps.some((p) => p.band === (y === b.high ? b.max : b.min)))
        assert.ok(b.low === y || b.high === y)
        assert.ok(f.fixed.has(y))
        if (lit.has(b)) r.turnEdits++
        if (y === b.high) r.brighter++
        else r.darker++
        r.changed++
        r.first ??= pixel(b, n)
      }
      // Count interior tone boundaries between matching material pigments.
      for (const j of [q % n < n - 1 ? q + 1 : -1, q + n]) {
        const d = f.cells.get(j)
        if (d && d.id === b.id && d.pigment === b.pigment && y !== tint(d)) r.boundaries++
      }
      const c = links.get(b),
        d = links.get(c)
      if (c && b.color === c.color && y !== tint(c)) r.splitLinks++
      if (!d) continue
      r.triples++
      const before = reversal(b.color, c.color, d.color)
      const after = reversal(y, tint(c), tint(d))
      if (after) r.flips++
      if (before !== after) {
        const event = {
          at: pixel(c, n),
          face: c.face,
          turn: lit.has(c),
          path: [b, c, d].map((p) => [
            ...pixel(p, n),
            p.color,
            tint(p),
            p.min,
            p.max,
            p.bright,
            p.taps.length,
          ]),
        }
        r[after ? 'added' : 'removed'].push(event)
      }
    }
  }
  assert.equal(
    r.changed,
    changes.reduce((sum, c) => sum + c.size, 0),
  )
  if (key === 'run') assert.equal(r.splitLinks, 0)
  if (key === 'guarded' || key === 'span' || key === 'run') assert.equal(r.turnEdits, 0)
  if (key === 'span' || key === 'run') assert.ok([...r.removed, ...r.added].every((event) => !event.turn))
  return r
}

// Counterfactual control: repeat exactly the same fitted pose and normal
// field. Only change the sampling phase of the middle image, never refit it.
function microShifts(cache, camera, fit, n) {
  const collect = toneEvidence(cache, camera, n)
  const shifted = (dx, dy, t) => {
    const cam = camera.clone()
    cam.projectionMatrix.elements[12] += (2 * dx) / n
    cam.projectionMatrix.elements[13] -= (2 * dy) / n
    const pass = cacheRaster(cache, fit, cam, n, 4)
    pass.project(0)
    let frame
    pass.raster(true, (views) => {
      frame = collect(t, views)
    })
    return frame
  }
  const start = shifted(0, 0, 0),
    end = shifted(0, 0, 2)
  return [
    [0.125, 0],
    [-0.125, 0],
    [0, 0.125],
    [0, -0.125],
  ].map(([dx, dy]) => {
    const frames = [start, shifted(dx, dy, 1), end]
    const selection = selectTones(frames, n, false)
    assert.equal(selection.lit.size, 0)
    const base = measure(frames, n, selection, 'base'),
      after = measure(frames, n, selection, 'run')
    return {
      dx,
      dy,
      triples: base.triples,
      before: base.flips,
      after: after.flips,
      added: after.added.length,
      correctedMiddle: after.removed.filter(({ path }) => path[1][3] !== path[1][4]).length,
      changedEnds: after.removed.filter(({ path }) => path[0][3] !== path[0][4] || path[2][3] !== path[2][4])
        .length,
    }
  })
}

// Diagnostic only. Uncompensated screen-space ABA includes real motion
// and previously untrackable pixels. Never use this count to edit the clip.
function screenChanges(images, edits, loop) {
  const after = images.map((image, t) => {
    const result = image.slice()
    for (const [q, value] of edits[t].run) result[q] = value
    return result
  })
  const report = { before: 0, removed: 0, added: 0, first: null }
  const count = images.length
  for (let t = loop ? 0 : 1; t < count - (loop ? 0 : 1); t++) {
    const a = (t + count - 1) % count,
      b = (t + 1) % count
    for (let q = 0; q < images[t].length; q++) {
      if (!images[a][q] || !images[t][q] || !images[b][q]) continue
      const first = reversal(images[a][q], images[t][q], images[b][q])
      const last = reversal(after[a][q], after[t][q], after[b][q])
      if (first) report.before++
      if (first && !last) report.removed++
      if (!first && last) {
        report.added++
        report.first ??= [t + 1, q]
      }
    }
  }
  return report
}

function analyze({ id, clip, opaque, sampled, frames, images, cache, world, fit, n, timeline }) {
  const start = performance.now()
  const choice = selectTones(frames, n, timeline.loop)
  const solveMs = performance.now() - start
  const { edits, links, lit, candidates } = choice
  const report = {
    id,
    clip,
    opaque,
    sampled,
    links: links.size,
    rejected: Object.fromEntries(
      Object.keys(frames[0].rejected).map((k) => [k, frames.reduce((s, f) => s + f.rejected[k], 0)]),
    ),
    spanLocked: [...candidates].filter((c) => choice.protectedSpan.has(c)).length,
    mixed: frames.reduce((sum, f) => sum + [...f.cells.values()].filter((c) => c.min !== c.max).length, 0),
    candidates: candidates.size,
    protected: [...candidates].filter((c) => lit.has(c)).length,
  }
  for (const key of ['base', 'blind', 'guarded', 'span', 'run'])
    report[key] = measure(frames, n, choice, key, images)
  report.screen = screenChanges(images, edits, timeline.loop)
  report.phase = microShifts(cache, world.camera, fit, n)
  return { report, edits, solveMs }
}
await runStudy({
  name: 'tone-selection',
  variant: 'run',
  validation,
  pilot,
  holdout,
  evidence: toneEvidence,
  analyze,
})
