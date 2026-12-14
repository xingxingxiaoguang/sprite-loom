import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake } from '../../src/bake.js'
import { solveLoop, paint } from '../../src/pipeline/render/output.js'
import { skinFixture } from '../fixtures/skin-fixture.js'
const base = {
  model: 'sprout',
  action: 'motion',
  size: 64,
  frames: 24,
  outline: true,
}

test('closed loop energy agrees with brute force including the wraparound transition', () => {
  const penalty = 0.27
  for (const c of [
    [0.52, 0.08, 0.48, 0.45, 0.94, 0.95, 0.46],
    [0.55, 0.45, 0.55, 0.39],
    [0, 0.99, 0.05, 0.48, 0.82, 0.32, 0.76],
  ]) {
    function energy(mask) {
      let total = 0
      for (let i = 0; i < c.length; i++) {
        if ((c[i] <= 0.06 && mask[i]) || (c[i] >= 0.94 && !mask[i])) return Infinity
        total += mask[i] ? 1 - c[i] : c[i]
        if (mask[i] !== mask[(i + 1) % c.length]) total += penalty
      }
      return total
    }
    let best = Infinity
    for (let i = 0; i < 1 << c.length; i++) best = Math.min(best, energy(c.map((_, j) => (i >> j) & 1)))
    assert.ok(Math.abs(best - energy(solveLoop(c, penalty))) < 1e-6)
  }
})
for (const model of ['sprout', 'airship'])
  test(model + ' rigid translations preserve all pixels in motion coordinates', async () => {
    const { raw, stable, n, T, groups, offsets } = await bake({ ...base, model, action: 'drift' })
    assert.equal(groups, 1)
    assert.equal(stable.mean, 0)
    assert.ok(raw.mean > 0)
    for (let i = 0; i < T; i++) {
      const { x, y } = offsets[i]
      const initial = stable.frames[0].pixels
      for (let k = 0; k < n * n; k++) {
        const p = (k % n) - x,
          q = Math.floor(k / n) - y
        const expected = p >= 0 && p < n && q >= 0 && q < n ? initial[q * n + p] : 0
        assert.equal(stable.frames[i].pixels[k], expected)
      }
    }
  })
test('articulation remains visible and motion-compensated difference covers last to first', async () => {
  const r = await bake(base)
  assert.ok(r.groups > 1 && r.stable.mean > 0 && r.stable.mean < r.raw.mean)
  assert.ok(r.stable.frames[0].diff.some(Boolean))
  assert.equal(r.stable.clipped, false)
})
test('outline never wraps across image rows', () => {
  const mask = new Uint8Array(9)
  mask[3] = 1
  const result = paint(new Uint32Array(9).fill(1), mask, 3, true)
  assert.ok(result[0] && result[4] && result[6])
  assert.equal(result[2], 0)
})
test('one imported skinned GLB mesh resolves two independent groups', async () => {
  const file = await skinFixture()
  const r = await bake({ ...base, model: 'glb', file, frames: 12, outline: false })
  assert.equal(r.groups, 2)
  assert.equal(r.stable.mean, 0)
  const area = ({ pixels }) => pixels.reduce((s, p) => s + Number(p !== 0), 0)
  assert.ok(new Set(r.raw.frames.map(area)).size > 1)
  assert.equal(new Set(r.stable.frames.map(area)).size, 1)
  assert.notDeepEqual(r.stable.frames[0].pixels, r.stable.frames[3].pixels)
})
test('walking clip keeps the visor and eyes identical while limbs animate', async () => {
  const { raw, stable, n, offsets } = await bake(base)
  function different({ frames }) {
    let count = 0
    // Test-only image crop, in the main group's reference coordinates.
    for (let t = 1; t < frames.length; t++) {
      const { x: dx, y: dy } = offsets[t]
      for (let y = 20; y <= 30; y++)
        for (let x = 13; x <= 35; x++) {
          if (frames[0].pixels[y * n + x] !== frames[t].pixels[(y + dy) * n + x + dx]) count++
        }
    }
    return count
  }
  assert.ok(different(raw) > 0)
  assert.equal(different(stable), 0)
})
