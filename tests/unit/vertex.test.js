import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { bake } from '../../src/bake.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { detectPulses } from '../../src/pipeline/motion/recovery.js'

const options = {
  model: 'sprout',
  action: 'motion',
  frames: 24,
  size: 64,
  outline: true,
}

test('Cached projections run after discarding the rig and source scene, with random access', async () => {
  const world = await makeScene(options)
  const cache = captureGeometry(world, 24)
  assert.equal(cache.bytes, cache.count * 6 * 4 * 24)
  const snapshot = cache.positions[7].slice()
  world.scene.clear()
  world.pose = () => assert.fail('cache replay touched the rig')
  const fit = fitRegions({ positions: cache.positions, topology: cache.topology }, world.camera, 64)
  assert.equal(fit.groups, 9)
  assert.equal(fit.coverage, 1)
  const renderer = cacheRaster(cache, fit, world.camera, 64, 4)
  renderer.project(7)
  const a = renderer.raster(false),
    b = renderer.raster(true)
  assert.notDeepEqual(a.cover, b.cover)
  renderer.project(19)
  assert.notDeepEqual(renderer.raster(true).color, b.color)
  renderer.project(7)
  assert.deepEqual(renderer.raster(true), b)
  assert.deepEqual(cache.positions[7], snapshot)
})
test('60-frame translation preserves all RGBA values including the outline', async () => {
  const r = await bake({ ...options, frames: 60, action: 'drift' })
  assert.deepEqual(r.recovery.detected, [])
  assert.equal(r.groups, 1)
  assert.ok(r.raw.mean > 0)
  assert.equal(r.stable.mean, 0)
  for (let i = 0; i < r.T; i++) {
    const { x, y } = r.offsets[i]
    for (let k = 0; k < r.n * r.n; k++) {
      const p = (k % r.n) - x,
        q = Math.floor(k / r.n) - y
      const expected = p >= 0 && p < r.n && q >= 0 && q < r.n ? r.stable.frames[0].pixels[q * r.n + p] : 0
      assert.equal(r.stable.frames[i].pixels[k], expected)
    }
  }
})
test('a single morph mesh without bones yields distinct rigid motions and retains jumps', async () => {
  const r = await bake({ ...options, model: 'morph' })
  assert.deepEqual(r.recovery.detected, [])
  assert.equal(r.groups, 4)
  assert.equal(r.coverage, 1)
  assert.ok(r.stable.mean < r.raw.mean / 3)
  assert.notDeepEqual(r.stable.frames[0].pixels, r.stable.frames[6].pixels)
  assert.equal(r.stable.clipped, false)
})
test('a pure rotation retains its pivot, with no artificial translation', async () => {
  const r = await bake({ ...options, model: 'airship', action: 'turn', frames: 12 })
  assert.deepEqual(r.recovery.detected, [])
  assert.deepEqual(r.stable, r.raw)
  assert.ok(r.raw.mean > 0)
})
test('mixed triangles taper corrections at a joint, non-rigid vertices are left alone', () => {
  const cam = new T.OrthographicCamera(-32, 32, 32, -32, 0.1, 500)
  const p = new Float32Array([
    0, 0, 0, 4, 0, 0, 0, 4, 0, 4, 4, 0, 0, 8, 0, 4, 8, 0, 0, 10, 0, 4, 10, 0, 0, 13, 0, 4, 13, 0, 0, 16, 0, 4,
    16, 0,
  ])
  const q = p.slice()
  for (let j = 18; j < q.length; j += 3) q[j] += 1.4
  const topology = new Uint32Array(
    Array.from({ length: 5 }, (_, i) => [
      2 * i,
      2 * i + 1,
      2 * i + 2,
      2 * i + 1,
      2 * i + 3,
      2 * i + 2,
    ]).flat(),
  )
  const poses = Array.from({ length: 24 }, (_, i) =>
    p.map((v, j) => v + (q[j] - v) * Math.cos((i * Math.PI) / 12)),
  )
  assert.deepEqual(detectPulses({ positions: poses, topology }, cam, 64).detected, [])
  const fit = fitRegions({ positions: [p, q], topology }, cam, 64)
  assert.equal(fit.groups, 2)
  assert.deepEqual([...fit.weights], [1, 1, 0.5, 0.5, 0, 0, 0, 0, 0.5, 0.5, 1, 1])
  const scaled = p.map((v) => v * 2)
  const fallback = fitRegions({ positions: [p, scaled], topology }, cam, 64)
  assert.equal(fallback.groups, 0)
  assert.equal(fallback.coverage, 0)
  assert.ok(fallback.weights.every((v) => !v))
})
