import { sequenceSpec } from '../../src/delivery/atlas.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake, makeScene } from '../../src/bake.js'
import { planProject } from '../../src/inputs/project.js'
import { skinFixture } from '../fixtures/skin-fixture.js'
const options = { model: 'glb', action: 'motion', frames: 24, size: 64, outline: false }
test('same pose: share zoom and origin together, without changing the authored translation', async () => {
  const file = await skinFixture()
  const motion = await bake({ ...options, file })
  const project = await planProject({ actions: [{ id: 'bend', loop: false, clip: 0 }] }, file)
  const framing = project.views[0].framing
  assert.deepEqual(motion.auto, framing)
  const shot = await bake({ ...options, file, framing })
  for (const [i, frame] of motion.stable.frames.entries())
    assert.deepEqual(frame.pixels, shot.stable.frames[i].pixels)
  assert.equal(Boolean(motion.stable.clipped), false)
  // Drift is procedural and goes beyond the authored poses. Preserve the
  // original swept-volume control to leave room for both trajectories.
  const m = await bake({ ...options, file, framing: shot.auto })
  const args = { ...options, file, action: 'drift' }
  const d = await bake(args)
  for (const [kind, view, rgba, alpha] of [
    ['original', d.auto, 289, 178],
    ['camera', { ...d.auto, extent: m.auto.extent }, 252, 144],
    ['offset', { ...d.auto, offset: m.auto.offset }, 208, 161],
    ['both', m.auto, 0, 0],
  ]) {
    const r = await bake({ ...args, framing: view })
    const first = m.stable.frames[0].pixels,
      b = r.stable.frames[0].pixels
    assert.equal(first.filter((v, k) => v !== b[k]).length, rgba, kind)
    assert.equal(first.filter((v, k) => v >>> 24 !== b[k] >>> 24).length, alpha, kind)
    if (kind === 'both') {
      assert.ok(!r.stable.clipped)
      const old = await makeScene(args),
        shared = await makeScene({ ...args, framing: view })
      for (let i = 0; i < 24; i++) {
        old.pose(i / 24)
        shared.pose(i / 24)
        assert.deepEqual(old.root.position, shared.root.position)
      }
    }
  }
})
test('a library framing change invalidates a review even when both pixel streams happen to match', async () => {
  const file = await skinFixture({ bursts: true })
  const args = { ...options, file, frames: 36 }
  const auto = await bake(args)
  assert.equal(auto.review.scope, 'clip')
  const view = await bake({ ...args, framing: auto.auto })
  assert.deepEqual(auto.stable.frames[0].pixels, view.stable.frames[0].pixels)
  assert.notEqual(auto.review.signature, view.review.signature)
  await assert.rejects(bake({ ...args, framing: auto.auto, review: auto.review }), /不匹配/)
})

test('exported settings replay both automatic and explicit GLB framing with the matching decisions', async () => {
  const file = await skinFixture({ bursts: true })
  const input = { ...options, frames: 36, file, clipIndex: 0, edgeStrength: 40, protect: true }
  const automatic = await bake(input)
  for (const framing of [undefined, automatic.auto]) {
    const settings = { ...input, framing }
    const r = framing ? await bake(settings) : automatic
    const meta = sequenceSpec(r, settings, 'sample.glb')
    assert.equal(meta.method, 'stable')
    assert.equal(meta.file, undefined)
    assert.equal(meta.review, 'review.json')
    const replay = await bake({ ...JSON.parse(JSON.stringify(meta)), file, review: r.review })
    assert.deepEqual(replay.stable, r.stable)
  }
})
