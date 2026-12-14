import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { bake } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { bakeCache } from '../../src/pipeline/bake-cache.js'
import { applyReview, previewChoice } from '../../src/pipeline/review.js'
import { innerEdges } from '../../src/pipeline/render/inner.js'
import { innerStyle } from '../../src/settings.js'

function layers(frontColor = 0xaaaaaa) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 20)
  camera.position.z = 8
  camera.updateMatrixWorld()
  const plane = (width, height, color) => {
    const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ color }))
    scene.add(mesh)
    return mesh
  }
  plane(3, 3, 0xaaaaaa)
  const front = plane(1, 2, frontColor)
  front.position.z = 1
  return (options = {}) => {
    const cache = captureGeometry({ scene, pose: () => scene.updateMatrixWorld(true) }, 4)
    return bakeCache(cache, camera, { size: 32, ...options })
  }
}

const ink = { innerStrength: 100, innerColor: '#1234ab', innerCrease: 0 }

test('same-color occlusion draws a single far-side line and leaves raw, alpha and silhouette intact', async () => {
  const render = layers()
  const plain = await render({ outline: true })
  const styled = await render({ outline: true, ...ink })
  const off = await render({ outline: true, ...ink, innerStrength: 0 })
  assert.deepEqual(off.stable, plain.stable)
  assert.deepEqual(styled.raw, plain.raw)
  const row = 16 * 32
  const before = plain.stable.frames[0].pixels
  assert.equal(before[row + 11], before[row + 12])
  for (const frame of styled.stable.frames) {
    const changed = []
    frame.pixels.forEach((p, k) => {
      assert.equal(p >>> 24, before[k] >>> 24)
      if (p !== before[k]) {
        assert.equal(p, 0xffab3412)
        changed.push(k)
      }
    })
    assert.deepEqual(changed.filter((k) => Math.floor(k / 32) === 16), [row + 11, row + 20])
    assert.equal(changed.length, 2 * (8 + 16))
    assert.deepEqual(frame.diff, plain.stable.frames[0].diff)
  }
})

test('adaptive contrast attenuates an existing color break and strength blends the chosen color', async () => {
  const render = layers(0x111111)
  const at = async (options) => (await render(options)).stable.frames[0].pixels[16 * 32 + 11] & 255
  const base = await at({})
  const dark = await at({ ...ink, innerAdaptive: false })
  assert.equal(dark, 0x12)
  assert.equal(await at({ ...ink, innerAdaptive: false, innerStrength: 50 }), Math.round((base + dark) / 2))
  const adaptive = await at(ink)
  assert.ok(adaptive > dark && adaptive < base)
  assert.equal(await at({ ...ink, innerDepth: 0 }), base)
  assert.equal(await at({ ...ink, innerColor: 'auto', innerAdaptive: false }), Math.round(base * 0.18))
})

test('inclined continuous surfaces have no depth lines, and a normal crease can be tuned independently', () => {
  const n = 4, S = 4, width = n * S
  const depth = Float64Array.from({ length: width * width }, (_, i) => (i % width) * 3)
  const normals = new Float32Array(depth.length * 3)
  for (let i = 0; i < depth.length; i++) normals[3 * i + (i % width < 8 ? 2 : 0)] = 1
  assert.ok(!innerEdges(depth, null, n, S, 1, ink).some(Boolean))
  const edges = innerEdges(depth, normals, n, S, 1, { innerDepth: 0, innerCrease: 100 })
  assert.deepEqual(Array.from(edges.keys()).filter((i) => edges[i]), [2, 10, 18, 26])
  // A transparent gap between the two surfaces must not count as a crease.
  for (let i = 7; i < depth.length; i += width) depth[i] = -Infinity
  assert.ok(!innerEdges(depth, normals, n, S, 1, { innerDepth: 0, innerCrease: 100 }).some(Boolean))
})

test('inner lines on a drifting character are pixel exact in motion coordinates', async () => {
  const options = { model: 'sprout', action: 'drift', frames: 24, size: 48 }
  const plain = await bake(options)
  const result = await bake({ ...options, ...ink, innerCrease: 60 })
  const { n, offsets, stable } = result
  assert.notDeepEqual(stable.frames[0].pixels, plain.stable.frames[0].pixels)
  stable.frames.forEach(({ pixels }, i) => {
    const { x, y } = offsets[i]
    for (let k = 0; k < pixels.length; k++) {
      const a = (k % n) - x, b = Math.floor(k / n) - y
      const v = a >= 0 && b >= 0 && a < n && b < n ? stable.frames[0].pixels[b * n + a] : 0
      assert.equal(pixels[k], v)
    }
  })
})

test('review, override and replay preserve styled samples and reject changed line settings', async () => {
  const options = { model: 'sprout', action: 'duet', frames: 24, size: 64, edgeStrength: 35, ...ink }
  const result = await bake(options)
  const decision = structuredClone(result.review)
  decision.events[1].choice = 'candidate'
  const preview = previewChoice(result, 1, 'candidate')
  applyReview(result, decision)
  assert.deepEqual(result.stable, preview)
  const replay = await bake({ ...options, review: decision })
  assert.deepEqual(replay.stable, result.stable)
  await assert.rejects(bake({ ...options, review: decision, innerColor: '#ff00aa' }), /不匹配/)
})

test('inner settings validate numeric ranges, adaptive flag and six-digit sRGB colors', () => {
  for (const key of ['innerStrength', 'innerCrease', 'innerDepth'])
    for (const value of [null, NaN, -1, 101, '40']) assert.throws(() => innerStyle({ [key]: value }))
  for (const innerColor of ['#fff', 'blue', '#12345678', 123, null])
    assert.throws(() => innerStyle({ innerColor }))
  assert.throws(() => innerStyle({ innerAdaptive: 1 }))
  assert.equal(innerStyle({ innerColor: '#AABbCC' }).innerColor, '#aabbcc')
})
