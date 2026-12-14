import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { recover } from '../../src/pipeline/motion/recovery.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'

test('foreground geometry occludes and then reveals a different moving group', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 20)
  camera.position.z = 8
  camera.updateMatrixWorld()
  const geometry = new T.BoxGeometry(1.5, 1.5, 0.5)
  const front = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0xff0000 }))
  const back = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0x0000ff }))
  scene.add(front, back)
  function pose(u) {
    front.position.set(1.6 * Math.cos(2 * Math.PI * u), 0, 1)
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, camera, pose }, 4)
  const r = cacheRaster(cache, fitRegions(cache, camera, 32), camera, 32, 4)
  const atCenter = []
  for (let i = 0; i < 4; i++) {
    r.project(i)
    const k = 16 * 32 + 16
    const a = r.raster(false),
      b = r.raster(true)
    assert.equal(b.cover[k], 1)
    assert.equal(a.color[k], b.color[k])
    atCenter.push(b.owner[k])
  }
  assert.notEqual(atCenter[0], atCenter[1])
  assert.equal(atCenter[0], atCenter[2])
  assert.equal(atCenter[1], atCenter[3])
})

test('recovery uses current depth through occlusion, a deformed foreground and reveal', () => {
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 20)
  camera.position.z = 8
  camera.updateMatrixWorld()
  const makeBox = (color) => new T.Mesh(new T.BoxGeometry(1.2, 1.2, 0.5), new T.MeshBasicMaterial({ color }))
  const front = makeBox(0xff0000),
    back = makeBox(0x0000ff)
  scene.add(back, front)
  function pose(u) {
    front.position.set(1.3 * Math.cos(u * 2 * Math.PI), 0, 1)
    front.scale.x = u === 0.25 ? 0.8 : 1
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, camera, pose }, 12)
  const fit = fitRegions(cache, camera, 32)
  const raster = cacheRaster(cache, fit, camera, 32, 4)
  const samples = cache.positions.map((_, t) => {
    raster.project(t)
    return raster.raster(true)
  })
  const result = recover(cache, camera, 32, fit, samples)
  assert.equal(result.info.reason, 'unsupported')
  assert.deepEqual(result.info.detected, [3])
  assert.equal(result.base[3], samples[3])
  const center = 16 * 32 + 16
  const colors = result.base.map((s) => s.color[center])
  assert.notEqual(colors[0], colors[3])
  assert.equal(colors[0], colors[6])
  assert.equal(colors[3], colors[9])
  assert.ok(result.base.every((s) => s.cover[center] === 1))
})
