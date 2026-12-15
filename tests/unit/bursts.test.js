import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake } from '../../src/bake.js'
import { bakeCache } from '../../src/pipeline/bake-cache.js'
import { applyReview, previewChoice, outputStats } from '../../src/pipeline/review.js'
import { decisionScope } from '../../src/pipeline/motion/recovery.js'
import {
  stressInput,
  score,
  visorReference,
  referenceImages,
  squashInput,
  heldOut,
  mismatch,
} from '../fixtures/geometry-fixture.js'

const options = { model: 'sprout', action: 'bursts', frames: 24, size: 64 }
const pairs = [
  { actions: ['hold6', 'hold'], hits: [1, 2, 3, 4, 5, 6, 7] },
  { actions: ['split6', 'bursts'], hits: [1, 2, 3, 12, 13, 14, 15] },
]
for (const { actions, hits } of pairs) {
  for (const count of [6, 7]) {
    const action = actions[count - 6]
    test('real poses and expression retained across the decision boundary for ' + action, async () => {
      const input = await stressInput({ hits: hits.slice(0, count) })
      const r = await bake({ ...options, action })
      assert.deepEqual(r.recovery.detected, input.hits)
      assert.equal(r.review.scope, count === 6 ? 'segment' : 'clip')
      assert.ok(r.review.events.every((e) => e.status === 'auto'))
      assert.deepEqual(r.stable.region.changes, score(visorReference(input), input).switches)
      assert.deepEqual(r.stable.region.changes.filter(Boolean), Array(actions[1] === 'hold' ? 2 : 4).fill(8))
      assert.equal(r.stable.region.normal, 0)
      assert.equal(r.stable.region.changes[0], 0)
      const clean = (await stressInput({ hits: [] })).cache
      assert.equal(mismatch(r.stable.frames, referenceImages(input, clean)), 0)
    })
  }
}

test('rotating the loop preserves a contiguous burst across the seam and leaves the cache intact', async () => {
  const i = await stressInput({ hits: pairs[1].hits, start: 13 })
  const geometry = [i.cache.positions, i.cache.normals, i.cache.topology]
  const snapshot = structuredClone(geometry)
  const result = await bakeCache(i.cache, i.camera, options)
  assert.deepEqual(
    result.review.events[0].runs.map((r) => r.frames),
    [
      [13, 14, 15],
      [24, 1, 2, 3],
    ],
  )
  assert.deepEqual(score(result.stable.frames, i).switches, score(visorReference(i), i).switches)
  assert.deepEqual(geometry, snapshot)
})
test('a strict clean majority is required before refitting', () => {
  for (const count of [12, 13, 24]) assert.equal(decisionScope(count, 24), null)
  assert.equal(decisionScope(11, 24), 'clip')
  assert.equal(decisionScope(6, 24), 'segment')
})
test('one choice covers all poses and rejects unrelated recipes', async () => {
  const r = await bake(options)
  const decision = structuredClone(r.review)
  const original = r.stable
  const base = previewChoice(r, 0, 'base')
  // At the reference pose both fits use the same projection. Grouping alone
  // cannot change its colors. A subsequent clean pose still needs refitting.
  assert.deepEqual(original.frames[0].pixels, base.frames[0].pixels)
  assert.notDeepEqual(original.frames[8].pixels, base.frames[8].pixels)
  decision.events[0].choice = 'base'
  applyReview(r, decision)
  assert.deepEqual(r.stable, base)
  assert.equal(outputStats(r).refit, false)
  assert.deepEqual(outputStats(r).correctedFramesOneBased, [])
  const replay = await bake({ ...options, review: decision })
  assert.deepEqual(replay.stable, base)
  decision.events[0].choice = 'candidate'
  applyReview(r, decision)
  assert.deepEqual(r.stable, original)
  assert.equal(outputStats(r).refit, true)
  assert.equal(outputStats(r).correctedFramesOneBased.length, 7)
  for (const changes of [
    { schema: 'foreign' },
    { scope: 'segment' },
    { signature: 'wrong' },
    { events: [{ ...decision.events[0], choice: 'unknown' }] },
    { events: [{ ...decision.events[0], runs: [] }] },
    { events: [{ ...decision.events[0], frames: [2] }] },
  ]) {
    assert.throws(() => applyReview(r, { ...decision, ...changes }), /复核/)
    assert.deepEqual(r.stable, original)
  }
  await assert.rejects(bake({ ...options, action: 'duet', review: decision }), /复核/)
})
test('a large squash needs review and never substitutes a pose for the deformed cap', async () => {
  const input = await squashInput()
  const r = await bake({ ...options, model: 'morph', action: 'squash' })
  const [event] = r.review.events
  assert.equal(event.status, 'review')
  assert.deepEqual(event.correctedFrames, [])
  const original = r.stable
  const candidate = previewChoice(r, 0, 'candidate')
  const reference = referenceImages(input, input.clean)
  assert.ok(mismatch(candidate.frames, reference) < mismatch(original.frames, reference))
  assert.equal(mismatch(candidate.frames, original.frames, input.hits), 0)
  const decision = structuredClone(r.review)
  decision.events[0].choice = 'candidate'
  applyReview(r, decision)
  assert.deepEqual(r.stable, candidate)
  decision.events[0].choice = 'auto'
  applyReview(r, decision)
  assert.deepEqual(r.stable, original)
})
test('held-out GLB retains both contractions while the sphere moves', async () => {
  const i = await heldOut()
  const r = await bake({ ...options, model: 'glb', action: 'motion', file: i.file, frames: 36 })
  assert.deepEqual(r.recovery.detected, i.hits)
  const target = referenceImages(i, i.clean)
  assert.ok(mismatch(previewChoice(r, 0, 'base').frames, target) > 0)
  assert.equal(mismatch(r.stable.frames, target), 0)
  assert.ok(mismatch(r.stable.frames, referenceImages({ ...i, cache: i.clean }, i.clean), i.hits) > 0)
  assert.deepEqual(
    r.review.events[0].runs.map((run) => run.frames),
    [
      [5, 6, 7, 8, 9],
      [23, 24, 25, 26, 27],
    ],
  )
})
