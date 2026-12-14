import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'

// Three adjacent strips fill one pixel. Two separate strips have identical
// paint, so joint (motion, RGBA) voting used to split their support.
function strips() {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  for (const [x, width, color] of [
    [0, 0.25, 0xff0000],
    [0.5, 0.5, 0x0000ff],
    [0.25, 0.25, 0xff0000],
  ]) {
    const mesh = new T.Mesh(new T.PlaneGeometry(width, 1), new T.MeshBasicMaterial({ color }))
    mesh.position.set(x + width / 2, 0.5, 0)
    scene.add(mesh)
  }
  scene.updateMatrixWorld(true)
  const cache = captureGeometry({ scene, pose() {} }, 1)
  const fit = {
    faces: new Uint16Array([0, 0, 1, 1, 2, 2]),
    ids: new Uint16Array(cache.count),
    weights: new Float32Array(cache.count),
    tracks: [[{ dx: 0, dy: 0 }]],
  }
  function sample(motion, S = 4) {
    const pass = cacheRaster(cache, motion, camera, 1, S)
    pass.project(0)
    return pass.raster(false)
  }
  return { fit, sample, cache }
}

test('changing motion groups cannot recolor or move the visible surface', () => {
  const { fit, sample } = strips()
  const base = sample(fit)
  const merged = sample({ ...fit, faces: fit.faces.map(() => 0) })
  assert.deepEqual(merged.color, base.color)
  assert.deepEqual(merged.cover, base.cover)
  assert.deepEqual(merged.face, base.face)
  assert.equal(base.owner[0], 2)
  assert.equal(merged.owner[0], 1)
  assert.ok([3, 4].includes(base.face[0]))
  assert.equal((base.color[0] >>> 16) & 255, 255)
  const independent = sample(null)
  assert.deepEqual(independent.color, base.color)
  assert.deepEqual(independent.cover, base.cover)
  assert.deepEqual(independent.face, base.face)
})

test('merging display colors cannot change the motion label or surface', () => {
  const { fit, sample, cache } = strips()
  const before = sample(fit)
  const batch = cache.layouts[1].batches[0]
  const ramp = batch.ramp
  batch.ramp = cache.layouts[0].batches[0].ramp
  const after = sample(fit)
  assert.notDeepEqual(before.color, after.color)
  assert.deepEqual(after.owner, before.owner)
  assert.deepEqual(after.face, before.face)
  assert.deepEqual(after.cover, before.cover)
  batch.ramp = ramp
  assert.deepEqual(sample(fit), before)
})

test('a short-lived tie between gold shades and white gets fresh, depth-tested samples', () => {
  const { cache, sample, fit } = strips()
  const batch = cache.layouts[1].batches[0]
  const gold = 0xff2376a3,
    white = 0xffffffff,
    blue = 0xffff0000
  let taps = 0
  const colors = [white, white, gold, gold, 0xff2370a6, 0xff2370a6, 0xff2b81ac, 0xff2b81ac]
  // The two outside strips are separate drawing primitives and do not vote.
  batch.sample = () => colors[taps++ % colors.length]
  const a = sample(fit)
  assert.ok(taps > 8)
  assert.ok(colors.includes(a.color[0]) && a.color[0] !== white)
  taps = 0
  batch.sample = () => {
    taps++
    return blue
  }
  const b = sample(fit)
  assert.equal(taps, 8)
  assert.equal(b.color[0], blue)
  assert.deepEqual(a.face, b.face)
  assert.deepEqual(a.cover, b.cover)
  assert.deepEqual(a.owner, b.owner)
})

test('a local palette edit on a single textured mesh preserves its other side and visible geometry', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.z = 3
  camera.updateMatrixWorld()
  const bytes = new Uint8Array([210, 55, 20, 255, 28, 48, 205, 255])
  const map = new T.DataTexture(bytes, 2, 1)
  scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ map })))
  const cache = captureGeometry({ scene, pose() {} }, 1)
  const pass = cacheRaster(cache, null, camera, 4, 4)
  pass.project(0)
  const before = pass.raster(false)
  const original = bytes.slice()
  bytes.copyWithin(0, 4)
  const after = pass.raster(false)
  assert.deepEqual(after.face, before.face)
  assert.deepEqual(after.cover, before.cover)
  assert.deepEqual(after.owner, before.owner)
  for (let k = 0; k < 16; k++) {
    assert.equal(before.color[k] === after.color[k], k % 4 >= 2)
    assert.equal(after.color[k], before.color[3])
  }
  bytes.set(original)
  assert.deepEqual(pass.raster(false), before)
})
