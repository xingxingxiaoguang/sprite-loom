import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../src/bake.js'
import { applyReview, choicesFor } from '../src/review.js'
import { runs, proposeContinuity } from '../src/continuity.js'
import { cacheRaster } from '../src/raster.js'
import { fitRegions } from '../src/rigid.js'
import { makeScene } from '../src/scene.js'
import { captureGeometry } from '../src/cache.js'
import { recover } from '../src/recovery.js'
import { baseline, renderB2, stressInput } from '../scripts/stress-case.js'
import { skinFixture } from './skin-fixture.js'
import { visorChanges } from '../src/fixtures/pulse.js'

const options = { model: 'sprout', action: 'pulse', frames: 24, size: 64, outline: false, control: false }
function chooseDuet(review) {
  const recipe = structuredClone(review)
  recipe.events[1].choice = 'candidate'
  return recipe
}

// A second whole-character control: estimate trajectories on the unperturbed
// clip and apply them to the *actual* deformed positions and normals.
function knownProjection(clean, actual, camera, t) {
  const fit = fitRegions(clean, camera, 64)
  const raster = cacheRaster(actual, fit, camera, 64, 4)
  raster.project(t)
  return renderB2([raster.raster(true)], 64)[0].pixels
}
test('B2.4 corrects the isolated pose and preserves the actual expression, rotation and all other images', async () => {
  const r = await compare(options)
  const { cache, camera } = await stressInput()
  const clean = await stressInput({ hits: [] })
  assert.deepEqual(r.b24.frames[8].pixels, knownProjection(clean.cache, cache, camera, 8))
  assert.notDeepEqual(r.b24.frames[8].pixels, knownProjection(clean.cache, clean.cache, camera, 8))
  assert.deepEqual(r.b24.visor.changes.slice(8, 10), [7, 7])
  assert.equal(r.b24.visor.normal, 0)
  assert.deepEqual(r.b2.visor.changes.slice(8, 10), [40, 40])
  assert.deepEqual(r.b2.frames[8].pixels, r.b1.frames[8].pixels)
  for (let t = 0; t < 24; t++) if (t !== 8) assert.deepEqual(r.b24.frames[t].pixels, r.b2.frames[t].pixels)
})
test('one review decision covers three poses and the outgoing diff, and can be reverted without rebaking', async () => {
  const r = await compare({ ...options, action: 'duet' })
  const original = structuredClone(r.review)
  const recipe = chooseDuet(r.review)
  assert.deepEqual(
    original.events.map((e) => [e.frames, e.status]),
    [
      [[5], 'auto'],
      [[15, 16, 17], 'review'],
    ],
  )
  const auto = r.b24
  const first = auto.frames[4].pixels
  assert.notDeepEqual(first, r.b2.frames[4].pixels)
  assert.equal(auto.visor.mean.toFixed(2), '11.04')
  for (const t of [14, 15, 16]) assert.equal(auto.frames[t], r.b2.frames[t])
  applyReview(r, recipe)
  assert.equal(r.b24.visor.mean.toFixed(2), '2.25')
  assert.deepEqual(r.b24.visor.changes, visorChanges(r.b24.frames, r.diagnostic.offsets, r.n))
  assert.deepEqual(r.b24, r.candidate)
  assert.equal(first, r.b24.frames[4].pixels)
  assert.equal(r.b24.frames[17].pixels, r.b2.frames[17].pixels)
  const replay = await compare({ ...options, action: 'duet', review: recipe })
  assert.deepEqual(replay.b24, r.b24)
  applyReview(r, original)
  assert.deepEqual(r.b24, auto)
  applyReview(r, { ...original, events: original.events.map((e) => ({ ...e, choice: 'b2' })) })
  assert.equal(r.b24, r.b2)
})
test('reject mismatched input, missing frames, unavailable choices and untrusted evidence', async () => {
  const r = await compare({ ...options, action: 'duet' })
  const before = r.b24
  const recipe = chooseDuet(r.review)
  for (const bad of [
    { ...recipe, signature: 'other' },
    { ...recipe, events: [] },
    { ...recipe, events: recipe.events.map((e) => ({ ...e, frames: [5] })) },
    { ...recipe, events: recipe.events.map((e) => ({ ...e, choice: 'wrong' })) },
  ]) {
    assert.throws(() => applyReview(r, bad), /复核/)
    assert.equal(r.b24, before)
  }
  const tampered = structuredClone(recipe)
  tampered.events[1].status = 'auto'
  tampered.events[1].evidence = []
  tampered.events[1].choice = 'auto'
  applyReview(r, tampered)
  assert.deepEqual(r.b24, before)
  assert.equal(r.review.events[1].status, 'review')
  const noSupport = structuredClone(r.review)
  noSupport.events[1].status = 'unavailable'
  assert.throws(() => choicesFor(noSupport, recipe))
  await assert.rejects(compare({ ...options, action: 'duet', outline: true, review: recipe }), /不匹配/)
})
test('wraparound events are atomic even when the first pose is deformed', async () => {
  assert.deepEqual(runs([0, 1, 7, 11], 12), [[7], [11, 0, 1]])
  const r = await compare({ ...options, action: 'seam' })
  assert.deepEqual(r.review.events[0].frames, [24, 1, 2])
  assert.deepEqual(r.b24.visor.changes, visorChanges(r.b24.frames, r.diagnostic.offsets, r.n))
  assert.equal(r.b24.visor.changes[0], 0)
  const decision = structuredClone(r.review)
  decision.events[0].choice = 'b2'
  applyReview(r, decision)
  assert.equal(r.b24, r.b2)
})
test('a skinned GLB with a transient scale respects both the changed geometry and the other rigid island', async () => {
  const glb = { ...options, model: 'glb', action: 'motion', file: await skinFixture({ pulse: true }) }
  const r = await compare(glb)
  assert.deepEqual(r.recovery.detected, [8])
  const w = await makeScene(glb),
    plain = await makeScene({ ...glb, file: await skinFixture() })
  const clean = captureGeometry(plain, 24),
    actual = captureGeometry(w, 24)
  assert.deepEqual(clean.positions[0], actual.positions[0])
  const target = knownProjection(clean, actual, w.camera, 8)
  assert.notDeepEqual(r.b2.frames[8].pixels, target)
  assert.deepEqual(r.b24.frames[8].pixels, target)
  assert.notDeepEqual(target, knownProjection(clean, clean, w.camera, 8))
})
test('cache stays read-only and sustained deformation offers no overrides', async () => {
  for (const hits of [[8], [0, 1, 2, 3, 4, 5, 6]]) {
    const input = await stressInput({ hits })
    const { cache, camera, n } = input
    const before = structuredClone([cache.positions, cache.normals, cache.topology])
    const { fit, samples } = baseline(input)
    const recovery = recover(cache, camera, n, fit, samples)
    const proposal = proposeContinuity(cache, camera, n, fit, recovery)
    assert.deepEqual([cache.positions, cache.normals, cache.topology], before)
    if (hits.length > 1) {
      assert.equal(proposal.samples, samples)
      assert.deepEqual(proposal.events, [])
    }
  }
})
