import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake } from '../../src/bake.js'
import { sizes } from '../../src/settings.js'
import { previewChoice } from '../../src/pipeline/review.js'
import { recover } from '../../src/pipeline/motion/recovery.js'
import { baseline, stressInput, score, imagesFrom } from '../fixtures/geometry-fixture.js'

const options = { model: 'sprout', action: 'pulse', size: 64, frames: 24 }

test('protection can be skipped without changing the raw animation or retaining a review', async () => {
  const input = await stressInput()
  const { samples } = baseline(input)
  const off = await bake({ ...options, protect: false })
  const on = await bake(options)
  assert.equal(off.recovery.reason, 'disabled')
  assert.equal(off.review, undefined)
  assert.equal(off.alternatives, undefined)
  assert.deepEqual(off.raw, on.raw)
  assert.equal(off.stable.region.mean.toFixed(2), '36.79')
  assert.equal(on.stable.region.mean.toFixed(2), '0.67')
  assert.equal(on.stable.region.normal, 0)
  for (const [t, f] of imagesFrom(samples, 64).entries()) {
    assert.deepEqual(off.stable.frames[t].pixels, f.pixels)
    for (const stream of [on.raw, on.stable, off.stable])
      assert.equal(
        stream.frames[t].regionDiff.reduce((s, v) => s + v, 0),
        stream.region.changes[t],
      )
  }
  await assert.rejects(bake({ ...options, protect: false, review: on.review }), /复核/)
})

for (const size of sizes) {
  test('loop boundary at ' + size + ' px: unaffected poses match the clean animation', async () => {
    const clean = await bake({ ...options, size, action: 'motion' })
    const r = await bake({ ...options, size, action: 'seam' })
    assert.deepEqual(r.recovery.detected, [0, 1, 23])
    assert.equal(r.stable.region.normal, 0)
    const base = previewChoice(r, 0, 'base')
    for (let t = 0; t < r.T; t++) {
      if (r.diagnostic.hits.includes(t)) continue
      assert.deepEqual(r.stable.frames[t].pixels, clean.stable.frames[t].pixels)
      assert.deepEqual(base.frames[t].pixels, clean.stable.frames[t].pixels)
    }
  })
}
test('first, local, long and cyclically shifted pulses survive without a fixed frame limit', async () => {
  for (const params of [
    { hits: [0] },
    { hits: [8, 9, 10], start: 9 },
    { scope: 'cheek', hits: [8, 9, 10] },
    { scope: 'cheek', frames: 36, hits: [31, 32], amount: 0.007 },
    { frames: 60, hits: [57, 58, 59, 0, 1] },
  ]) {
    const input = await stressInput(params)
    const { cache, camera, n, hits } = input
    const { fit, samples } = baseline(input)
    const result = recover(cache, camera, n, fit, samples)
    assert.deepEqual(
      result.info.detected,
      hits.slice().sort((a, b) => a - b),
    )
    for (const t of hits) assert.equal(result.base[t], samples[t])
    const m = score(imagesFrom(result.base, n), input)
    assert.equal(m.normal, 0)
    assert.ok(m.all < score(imagesFrom(samples, n), input).all)
  }
})
