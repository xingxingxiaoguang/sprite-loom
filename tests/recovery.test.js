import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare, bake } from '../src/bake.js'
import { recover } from '../src/recovery.js'
import { baseline, stressInput, score, renderB2 } from '../scripts/stress-case.js'

const options = {
  model: 'sprout',
  action: 'pulse',
  size: 64,
  frames: 24,
  outline: false,
  compensate: true,
  optimize: true,
  strength: 60,
}

test('fixed comparison: independent scoring, read-only cache and exact protected pose', async () => {
  const input = await stressInput()
  const { cache, camera, n } = input
  const geometry = [cache.positions, cache.normals, cache.topology]
  const snapshot = structuredClone(geometry)
  const { fit, samples, b1, hybrid } = baseline(input)
  const prototype = recover(cache, camera, n, fit, samples, { prototype: true })
  const actual = recover(cache, camera, n, fit, samples)
  assert.deepEqual(geometry, snapshot)
  assert.equal(actual.info.reason, 'isolated')
  assert.deepEqual(actual.info.detected, [8])
  assert.equal(actual.samples[8], samples[8])
  const b2 = renderB2(actual.samples, n)
  assert.deepEqual(b2, renderB2(prototype.samples, n))
  assert.deepEqual(b2[8], b1[8])
  const summary = (images) => {
    const m = score(images, input)
    return [m.all.toFixed(2), m.normal.toFixed(2), m.pairs, m.switches[8], m.switches[9], m.seam]
  }
  assert.deepEqual(summary(b1), ['39.42', '38.27', 22, 56, 48, 14])
  assert.deepEqual(summary(hybrid), ['38.50', '37.27', 22, 56, 48, 14])
  assert.deepEqual(summary(b2), ['3.33', '0.00', 22, 40, 40, 0])
})

test('workbench pulse matches direct cache injection, C is independent and optional', async () => {
  const r = await compare(options)
  const { b1 } = baseline(await stressInput())
  const original = await bake(options)
  const onlyB = await compare({ ...options, control: false, compensate: false, optimize: false })
  assert.equal(r.b, r.b1)
  assert.deepEqual(r.b24, onlyB.b24)
  assert.deepEqual(r.b2, onlyB.b2)
  assert.deepEqual(r.b1, onlyB.b1)
  assert.deepEqual(r.a, onlyB.a)
  for (let i = 0; i < r.T; i++) {
    assert.deepEqual(r.b1.frames[i].pixels, b1[i].pixels)
    assert.deepEqual(r.c.frames[i].pixels, original.b.frames[i].pixels)
    for (const key of ['a', 'b1', 'b2', 'b24', 'c']) {
      const mask = r[key].frames[i].visorDiff
      assert.equal(
        mask.reduce((s, v) => s + v, 0),
        r[key].visor.changes[i],
      )
    }
  }
  assert.equal(r.b2.visor.normal, 0)
  assert.equal(r.b2.visor.pairs, 22)
  assert.ok(r.b2.visor.changes[8] > 0 && r.b2.visor.changes[9] > 0)
})

for (const size of [32, 48, 64, 96]) {
  test('loop boundary at ' + size + ' px: normal poses match the entire unaffected character', async () => {
    const clean = await compare({ ...options, size, action: 'motion', control: false })
    const r = await compare({ ...options, size, action: 'seam', control: false })
    assert.deepEqual(r.recovery.detected, [0, 1, 23])
    assert.equal(r.b2.visor.normal, 0)
    assert.equal(r.b2.visor.changes[0], r.b1.visor.changes[0])
    for (let i = 0; i < r.T; i++) {
      const expected = r.diagnostic.hits.includes(i) ? r.b1 : clean.b1
      assert.deepEqual(r.b2.frames[i].pixels, expected.frames[i].pixels)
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
    const { fit, samples, b1 } = baseline(input)
    const result = recover(cache, camera, n, fit, samples)
    assert.deepEqual(
      result.info.detected,
      hits.slice().sort((a, b) => a - b),
    )
    assert.equal(result.info.reason, 'isolated')
    if (hits.includes(0))
      assert.equal(recover(cache, camera, n, fit, samples, { prototype: true }).samples, samples)
    const images = renderB2(result.samples, n)
    for (const t of hits) assert.deepEqual(images[t], b1[t])
    const m = score(images, input)
    assert.equal(m.normal, 0)
    assert.ok(m.all < score(b1, input).all)
  }
})

test('long deformations fall back without changing geometry or sampling', async () => {
  const input = await stressInput({ hits: [1, 2, 3, 4, 5, 6, 7] })
  const { cache, camera, n, hits } = input
  const { fit, samples } = baseline(input)
  const result = recover(cache, camera, n, fit, samples)
  assert.deepEqual(result.info.detected, hits)
  assert.equal(result.info.reason, 'sustained')
  assert.equal(result.samples, samples)
  assert.equal(result.fit, fit)
})
