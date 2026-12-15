import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { gapProbe, separationLimit, strokeGap, strokeRelation } from '../fixtures/feature-gap.js'

test('a separating path can step diagonally but cannot cross an occluder or an interrupted column', () => {
  const grid = (...rows) => strokeGap(Uint8Array.from(rows.join(''), Number), rows[0].length)
  assert.equal(grid('110', '331', '223', '002').state, 'gap')
  assert.equal(grid('111', '313', '222').state, 'touch')
  assert.equal(grid('111', '343', '222').state, 'other')
  assert.equal(grid('111', '303', '222').state, 'other')
  assert.equal(grid('101', '333', '202').state, 'unknown')
  assert.equal(grid('10', '30', '20', '01', '03', '02').state, 'unknown')
  assert.equal(grid('22', '33', '11').state, 'unknown')
  assert.equal(grid('11', '33').state, 'missing')
  assert.equal(strokeRelation([3], [4], 4), 'apart')
})

test('the optimistic bound protects both strokes and immovable cells', () => {
  const free = new Set([4])
  assert.equal(separationLimit([0], [4, 8], free, 4), 'vertical')
  assert.equal(separationLimit([0], [4, 8], new Set(), 4), 'none')
  assert.equal(separationLimit([0], [4, 5], free, 4), 'apart')
  assert.equal(separationLimit([4], [4, 8], free, 4), 'none')
  assert.equal(separationLimit([0, 4], [4, 8], free, 4), 'vertical')
  assert.equal(separationLimit([0, 4], [4, 8], new Set(), 4), 'none')
})

// Two strips in the same solid-color primitive, with a 1/8 px gap.
// A third surface slides over just the gap. The coarse output never changes.
test('two kept sources can be one pixel even with a visible separator', () => {
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  const quad = (w, h, x, y, z) => new T.PlaneGeometry(w, h).translate(x, y, z).toNonIndexed()
  const solid = (color) => new T.MeshBasicMaterial({ color })
  const bars = new T.Mesh(
    mergeGeometries([quad(1, 7 / 16, 1.5, 2.78125, 1), quad(1, 7 / 16, 1.5, 2.21875, 1)]),
    solid(0x222222),
  )
  const shutter = new T.Mesh(quad(1, 1 / 8, 1.5, 2.5, 2), solid(0x226666))
  scene.add(new T.Mesh(quad(4, 4, 2, 2, 0), solid(0xffffff)), bars, shutter)
  const cache = captureGeometry(
    {
      scene,
      pose(t) {
        shutter.position.x = t ? 0 : 1
        scene.updateMatrixWorld(true)
      },
      surfaceRef(object) {
        return { tag: (i) => (object === bars ? (i < 6 ? 'a' : 'b') : object === shutter ? 'cover' : 'face') }
      },
    },
    2,
  )
  cache.details = { pins: ['a', 'b'].map((detail) => ({ detail, over: ['face'], weight: 1 })) }
  const pass = cacheRaster(cache, null, camera, 4, 4)
  const probe = gapProbe(cache, 4)
  const frames = [0, 1].map((t) => {
    pass.project(t)
    let evidence
    const result = pass.raster(true, (obs) => {
      evidence = probe(obs, ['a', 'b', 'face'])
    })
    assert.deepEqual(result.details.status, ['kept', 'kept'])
    assert.equal(evidence[4].state, 'touch')
    assert.equal(evidence[4].reduced, 'shared')
    assert.equal(evidence[32].reduced, 'shared')
    assert.equal(evidence.limit, 'none')
    return { color: result.color, evidence }
  })
  assert.deepEqual(frames[0].color, frames[1].color)
  assert.equal(frames[0].evidence[32].state, 'gap')
  assert.equal(frames[0].evidence[32].min, 4)
  assert.equal(frames[1].evidence[32].state, 'other')
})
