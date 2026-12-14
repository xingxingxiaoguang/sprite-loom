import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../src/bake.js'
import { makeScene } from '../src/scene.js'
import { skinFixture } from './skin-fixture.js'
const options = { model: 'glb', action: 'motion', frames: 24, size: 64, outline: false, control: false }
test('same pose: share zoom and origin together, without changing the authored translation', async () => {
  const file = await skinFixture()
  const m = await compare({ ...options, file })
  const args = { ...options, file, action: 'drift' }
  const d = await compare(args)
  for (const [kind, view, rgba, alpha] of [
    ['original', d.auto, 289, 178],
    ['camera', { ...d.auto, extent: m.auto.extent }, 252, 144],
    ['offset', { ...d.auto, offset: m.auto.offset }, 208, 161],
    ['both', m.auto, 0, 0],
  ]) {
    const r = await compare({ ...args, framing: view })
    const first = m.b25.frames[0].pixels,
      b = r.b25.frames[0].pixels
    assert.equal(first.filter((v, k) => v !== b[k]).length, rgba, kind)
    assert.equal(first.filter((v, k) => v >>> 24 !== b[k] >>> 24).length, alpha, kind)
    if (kind === 'both') {
      assert.ok(!r.b25.clipped)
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
  const auto = await compare(args)
  assert.equal(auto.review.scope, 'loop')
  const view = await compare({ ...args, framing: auto.auto })
  assert.deepEqual(auto.b25.frames[0].pixels, view.b25.frames[0].pixels)
  assert.notEqual(auto.review.signature, view.review.signature)
  await assert.rejects(compare({ ...args, framing: auto.auto, review: auto.review }), /不匹配/)
})
