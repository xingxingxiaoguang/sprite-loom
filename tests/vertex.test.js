import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compare, bake } from '../src/bake.js'
import { makeScene } from '../src/scene.js'
import { captureGeometry } from '../src/cache.js'
import { cacheRaster } from '../src/raster.js'
import { fitRegions } from '../src/rigid.js'
import { detectPulses } from '../src/recovery.js'
import { skinFixture } from './skin-fixture.js'

const options = {
  model: 'sprout',
  action: 'motion',
  frames: 24,
  size: 64,
  outline: true,
  compensate: true,
  optimize: true,
  strength: 60,
}

test('A/B can run after discarding the rig and source scene, with random access', async () => {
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
test('no temporal filter is applied to B, and C retains its original output', async () => {
  const r = await compare(options)
  assert.equal(r.b24, r.b2)
  assert.equal(r.b2, r.b1)
  assert.deepEqual(r.recovery.detected, [])
  const onlyB = await compare({ ...options, control: false, compensate: false, optimize: false })
  assert.deepEqual(r.b, onlyB.b)
  assert.deepEqual(r.a, onlyB.a)
  const original = await bake(options)
  for (let t = 0; t < r.T; t++) assert.deepEqual(r.c.frames[t].pixels, original.b.frames[t].pixels)
  assert.ok(r.b.mean < r.a.mean)
  assert.ok(r.b.mean > 0)
  assert.notDeepEqual(r.b.frames[0].pixels, r.b.frames[6].pixels)
  // Test-only window around the visor in its reference coordinates.
  function differences(stream) {
    let changes = 0
    for (let t = 1; t < r.T; t++) {
      const { x: dx, y: dy } = r.offsets[t]
      for (let y = 20; y <= 30; y++)
        for (let x = 13; x <= 35; x++) {
          changes += Number(
            stream.frames[0].pixels[y * r.n + x] !== stream.frames[t].pixels[(y + dy) * r.n + x + dx],
          )
        }
    }
    return changes
  }
  assert.ok(differences(r.a) > 0)
  assert.equal(differences(r.b), 0)
})
test('60-frame translation preserves all RGBA values including the outline', async () => {
  const r = await compare({ ...options, frames: 60, action: 'drift', control: false })
  assert.equal(r.b24, r.b2)
  assert.equal(r.b2, r.b1)
  assert.deepEqual(r.recovery.detected, [])
  assert.equal(r.groups, 1)
  assert.ok(r.a.mean > 0)
  assert.equal(r.b.mean, 0)
  for (let i = 0; i < r.T; i++) {
    const { x, y } = r.offsets[i]
    for (let k = 0; k < r.n * r.n; k++) {
      const p = (k % r.n) - x,
        q = Math.floor(k / r.n) - y
      const expected = p >= 0 && p < r.n && q >= 0 && q < r.n ? r.b.frames[0].pixels[q * r.n + p] : 0
      assert.equal(r.b.frames[i].pixels[k], expected)
    }
  }
})
test('a single morph mesh without bones yields distinct rigid motions and retains jumps', async () => {
  const r = await compare({ ...options, model: 'morph' })
  assert.equal(r.b24, r.b2)
  assert.equal(r.b2, r.b1)
  assert.deepEqual(r.recovery.detected, [])
  assert.equal(r.controlGroups, 1)
  assert.equal(r.groups, 4)
  assert.equal(r.coverage, 1)
  assert.ok(r.b.mean < r.a.mean / 3)
  assert.notDeepEqual(r.b.frames[0].pixels, r.b.frames[6].pixels)
  assert.equal(r.b.clipped, false)
})
test('vertex-only inference finds both rigid motions inside a skinned GLB', async () => {
  const r = await compare({ ...options, file: await skinFixture(), model: 'glb', control: false })
  assert.equal(r.b24, r.b2)
  assert.equal(r.b2, r.b1)
  assert.deepEqual(r.recovery.detected, [])
  assert.equal(r.groups, 2)
  assert.ok(r.a.mean > 0)
  assert.equal(r.b.mean, 0)
})
test('a pure rotation retains its pivot, with no artificial translation', async () => {
  const r = await compare({ ...options, model: 'airship', action: 'turn', frames: 12, control: false })
  assert.equal(r.b24, r.b2)
  assert.equal(r.b2, r.b1)
  assert.deepEqual(r.recovery.detected, [])
  assert.deepEqual(r.b, r.a)
  assert.ok(r.a.mean > 0)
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
