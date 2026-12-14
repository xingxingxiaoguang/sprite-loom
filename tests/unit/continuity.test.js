import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake } from '../../src/bake.js'
import { applyReview, choicesFor, previewChoice, outputStats } from '../../src/pipeline/review.js'
import { runs } from '../../src/pipeline/motion/continuity.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { imagesFrom, stressInput, visorChanges } from '../fixtures/geometry-fixture.js'
import { skinFixture } from '../fixtures/skin-fixture.js'

const options = { model: 'sprout', action: 'pulse', frames: 24, size: 64, outline: false }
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
  return imagesFrom([raster.raster(true)], 64)[0].pixels
}
test('protecting deformation corrects the isolated pose and preserves the actual expression, rotation and all other images', async () => {
  const r = await bake(options)
  const { cache, camera } = await stressInput()
  const clean = await stressInput({ hits: [] })
  assert.deepEqual(r.stable.frames[8].pixels, knownProjection(clean.cache, cache, camera, 8))
  assert.notDeepEqual(r.stable.frames[8].pixels, knownProjection(clean.cache, clean.cache, camera, 8))
  assert.deepEqual(r.stable.region.changes.slice(8, 10), [8, 8])
  assert.equal(r.stable.region.normal, 0)
  const base = previewChoice(r, 0, 'base')
  assert.deepEqual(base.region.changes.slice(8, 10), [38, 38])
  const unprotected = await bake({ ...options, protect: false })
  assert.deepEqual(base.frames[8].pixels, unprotected.stable.frames[8].pixels)
  for (let t = 0; t < 24; t++) if (t !== 8) assert.deepEqual(r.stable.frames[t].pixels, base.frames[t].pixels)
})
test('one review decision covers three poses and the outgoing diff, and can be reverted without rebaking', async () => {
  const r = await bake({ ...options, action: 'duet' })
  const original = structuredClone(r.review)
  const recipe = chooseDuet(r.review)
  assert.deepEqual(
    original.events.map((e) => [e.frames, e.status]),
    [
      [[5], 'auto'],
      [[15, 16, 17], 'review'],
    ],
  )
  const base = previewChoice(r, 0, 'base')
  const preview = previewChoice(r, 1, 'candidate')
  const auto = r.stable
  const first = auto.frames[4].pixels
  assert.notDeepEqual(first, base.frames[4].pixels)
  assert.equal(auto.region.mean.toFixed(2), '11.29')
  for (const t of [14, 15, 16]) assert.deepEqual(auto.frames[t], base.frames[t])
  applyReview(r, recipe)
  assert.equal(r.stable.region.mean.toFixed(2), '3.00')
  assert.deepEqual(r.stable.region.changes, visorChanges(r.stable.frames, r.diagnostic.offsets, r.n))
  assert.deepEqual(r.stable, preview)
  assert.deepEqual(first, r.stable.frames[4].pixels)
  assert.deepEqual(r.stable.frames[17].pixels, base.frames[17].pixels)
  const replay = await bake({ ...options, action: 'duet', review: recipe })
  assert.deepEqual(replay.stable, r.stable)
  applyReview(r, original)
  assert.deepEqual(r.stable, auto)
  applyReview(r, { ...original, events: original.events.map((e) => ({ ...e, choice: 'base' })) })
  assert.deepEqual(r.stable, base)
})
test('reject mismatched input, missing frames, unavailable choices and untrusted evidence', async () => {
  const r = await bake({ ...options, action: 'duet' })
  const before = r.stable
  const recipe = chooseDuet(r.review)
  for (const bad of [
    { ...recipe, signature: 'other' },
    { ...recipe, events: [] },
    { ...recipe, events: recipe.events.map((e) => ({ ...e, frames: [5] })) },
    { ...recipe, events: recipe.events.map((e) => ({ ...e, choice: 'wrong' })) },
  ]) {
    assert.throws(() => applyReview(r, bad), /复核/)
    assert.equal(r.stable, before)
  }
  const tampered = structuredClone(recipe)
  tampered.events[1].status = 'auto'
  tampered.events[1].evidence = []
  tampered.events[1].choice = 'auto'
  applyReview(r, tampered)
  assert.deepEqual(r.stable, before)
  assert.equal(r.review.events[1].status, 'review')
  const noSupport = structuredClone(r.review)
  noSupport.events[1].status = 'unavailable'
  assert.throws(() => choicesFor(noSupport, recipe))
  await assert.rejects(bake({ ...options, action: 'duet', outline: true, review: recipe }), /不匹配/)
})
test('wraparound events are atomic even when the first pose is deformed', async () => {
  assert.deepEqual(runs([0, 1, 7, 11], 12), [[7], [11, 0, 1]])
  const r = await bake({ ...options, action: 'seam' })
  assert.deepEqual(r.review.events[0].frames, [24, 1, 2])
  assert.deepEqual(r.stable.region.changes, visorChanges(r.stable.frames, r.diagnostic.offsets, r.n))
  assert.equal(r.stable.region.changes[0], 0)
  const decision = structuredClone(r.review)
  const base = previewChoice(r, 0, 'base')
  decision.events[0].choice = 'base'
  applyReview(r, decision)
  assert.deepEqual(r.stable, base)
})
test('a skinned GLB with a transient scale respects both the changed geometry and the other rigid island', async () => {
  const glb = { ...options, model: 'glb', action: 'motion', file: await skinFixture({ pulse: true }) }
  const r = await bake(glb)
  assert.deepEqual(r.recovery.detected, [8])
  const w = await makeScene(glb),
    plain = await makeScene({ ...glb, file: await skinFixture() })
  const clean = captureGeometry(plain, 24),
    actual = captureGeometry(w, 24)
  assert.deepEqual(clean.positions[0], actual.positions[0])
  const target = knownProjection(clean, actual, w.camera, 8)
  assert.notDeepEqual(previewChoice(r, 0, 'base').frames[8].pixels, target)
  assert.deepEqual(r.stable.frames[8].pixels, target)
  assert.notDeepEqual(target, knownProjection(clean, clean, w.camera, 8))
})
test('edge filtering uses the chosen samples across the entire cycle, including refitted labels', async () => {
  const args = { ...options, action: 'duet' }
  const normal = await bake(args)
  const strong = await bake({ ...args, edgeStrength: 65 })
  assert.deepEqual(normal.raw, strong.raw)
  assert.notEqual(normal.review.signature, strong.review.signature)
  assert.throws(() => applyReview(strong, normal.review), /不匹配/)
  assert.ok(
    normal.stable.frames.some((f, t) => f.pixels.some((p, k) => strong.stable.frames[t].pixels[k] !== p)),
  )
  const decision = chooseDuet(strong.review)
  const reference = previewChoice(strong, 1, 'candidate')
  const current = strong.stable
  applyReview(strong, decision)
  assert.deepEqual(strong.stable, reference)
  assert.deepEqual(outputStats(strong).correctedFramesOneBased, [5, 15, 16, 17])
  const replay = await bake({ ...args, edgeStrength: 65, review: decision })
  assert.deepEqual(strong.stable, replay.stable)
  decision.events[1].choice = 'auto'
  applyReview(strong, decision)
  assert.deepEqual(strong.stable, current)
})
