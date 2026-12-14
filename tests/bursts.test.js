import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../src/bake.js'
import { applyReview } from '../src/review.js'
import { proposeBursts } from '../src/bursts.js'
import { stressInput, renderB2, score, visorReference } from '../scripts/stress-case.js'
import {
  pairedInput,
  pairs,
  variants,
  measure,
  prepare,
  referenceImages,
  squashInput,
  heldOut,
  mismatch,
} from '../scripts/burst-case.js'

const options = { model: 'sprout', action: 'bursts', frames: 24, size: 64, outline: false, control: false }
const measureReference = (i) => score(visorReference(i), i).switches
const original = {
  continuous: [
    ['0.58', '0.00', 16],
    ['42.00', '36.19', 16],
  ],
  split: [
    ['1.17', '0.00', 15],
    ['38.88', '40.13', 15],
  ],
}
for (const pair of pairs) {
  for (const count of [6, 7]) {
    test('B2.4 paired baseline: ' + pair.name + ' ' + count + '/24', async () => {
      const input = await pairedInput(pair, count)
      const { recovery, hits } = input
      const { auto, events } = variants(input, recovery)
      const score = measure(auto, input)
      assert.deepEqual(recovery.info.detected, hits)
      assert.equal(recovery.info.reason, count === 6 ? 'isolated' : 'sustained')
      assert.equal(events.length, count === 7 ? 0 : pair.name === 'continuous' ? 1 : 2)
      assert.deepEqual([score.all, score.normal, score.pairs], original[pair.name][count - 6])
      const action =
        pair.name === 'continuous' ? (count === 6 ? 'hold6' : 'hold') : count === 6 ? 'split6' : 'bursts'
      const r = await compare({ ...options, action })
      assert.equal(mismatch(r.b24.frames, auto), 0)
      assert.deepEqual(r.b25.visor.changes, measureReference(input))
      const m = measure(r.b25.frames, input)
      assert.equal(m.normal, '0.00')
      assert.equal(m.seam, 0)
      assert.equal(m.pairs, score.pairs)
      assert.deepEqual(m.edges, pair.name === 'continuous' ? [7, 7] : [7, 7, 7, 7])
      if (count === 6) assert.equal(r.b25, r.b24)
      else {
        assert.equal(r.review.scope, 'loop')
        assert.equal(r.review.events[0].status, 'auto')
        assert.equal(r.review.events[0].runs.length, pair.name === 'continuous' ? 1 : 2)
        assert.equal(r.b25, r.candidate)
        const clean = (await stressInput({ hits: [] })).cache
        assert.equal(mismatch(r.b25.frames, referenceImages(input, clean)), 0)
      }
    })
  }
}

test('rotating the loop does not split a burst, alter geometry or change the clean phase', async () => {
  const i = prepare(await stressInput({ hits: pairs[1].union, start: 13 }))
  const snapshot = structuredClone([i.cache.positions, i.cache.normals, i.cache.topology])
  const result = proposeBursts(i.cache, i.camera, i.n, i.fit, i.recovery)
  assert.deepEqual(
    result.event.runs.map((r) => r.frames),
    [
      [13, 14, 15],
      [24, 1, 2, 3],
    ],
  )
  assert.deepEqual(score(renderB2(result.samples, i.n), i).switches, measureReference(i))
  assert.deepEqual([i.cache.positions, i.cache.normals, i.cache.topology], snapshot)
})
test('a strict clean majority is required before fitting', () => {
  const cache = { positions: Array(24) }
  for (const count of [12, 13, 24]) {
    const input = { info: { reason: 'sustained', detected: Array.from({ length: count }, (_, i) => i) } }
    assert.equal(proposeBursts(cache, null, 64, null, input).reason, 'insufficient')
  }
})
test('a loop decision reverts all normal and isolated frames and rejects unrelated recipes', async () => {
  const r = await compare(options)
  const decision = structuredClone(r.review)
  decision.events[0].choice = 'b24'
  const old = r.b24
  applyReview(r, decision)
  assert.equal(r.b25, old)
  const replay = await compare({ ...options, review: decision })
  assert.deepEqual(replay.b25, old)
  decision.events[0].choice = 'candidate'
  applyReview(r, decision)
  assert.equal(r.b25, r.candidate)
  assert.equal(r.b24, old)
  for (const changes of [
    { schema: 'pixelbake.review/1' },
    { scope: 'event' },
    { signature: 'wrong' },
    { events: [{ ...decision.events[0], choice: 'b2' }] },
    { events: [{ ...decision.events[0], frames: [2] }] },
  ]) {
    assert.throws(() => applyReview(r, { ...decision, ...changes }), /复核/)
    assert.equal(r.b25, r.candidate)
  }
  await assert.rejects(compare({ ...options, action: 'duet', review: decision }), /复核/)
})
test('a large squash needs review and never substitutes a pose for the deformed cap', async () => {
  const input = await squashInput()
  const r = await compare({ ...options, model: 'morph', action: 'squash' })
  const [event] = r.review.events
  assert.equal(event.status, 'review')
  assert.deepEqual(event.correctedFrames, [])
  assert.equal(r.b25, r.b24)
  const reference = referenceImages(input, input.clean)
  assert.ok(mismatch(r.candidate.frames, reference) < mismatch(r.b24.frames, reference))
  assert.equal(mismatch(r.candidate.frames, r.b24.frames, input.hits), 0)
  const decision = structuredClone(r.review)
  decision.events[0].choice = 'candidate'
  applyReview(r, decision)
  assert.equal(r.b25, r.candidate)
  decision.events[0].choice = 'auto'
  applyReview(r, decision)
  assert.equal(r.b25, r.b24)
})
test('held-out GLB retains the two contractions and original base while the sphere moves', async () => {
  const i = await heldOut()
  const r = await compare({ ...options, model: 'glb', action: 'motion', file: i.file, frames: 36 })
  assert.deepEqual(r.recovery.detected, i.hits)
  const target = referenceImages(i, i.clean)
  assert.ok(mismatch(r.b24.frames, target) > 0)
  assert.equal(mismatch(r.b25.frames, target), 0)
  assert.ok(mismatch(r.b25.frames, referenceImages({ ...i, cache: i.clean }, i.clean), i.hits) > 0)
  assert.deepEqual(
    r.review.events[0].runs.map((run) => run.frames),
    [
      [5, 6, 7, 8, 9],
      [23, 24, 25, 26, 27],
    ],
  )
})
