import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { traceVisibility } from '../../src/pipeline/render/visibility.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'

function sceneOf(x, width, frontX, frontWidth) {
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(0, 8, 8, 0, 0.1, 10)
  camera.position.z = 5
  camera.updateMatrixWorld()
  const add = (name, cx, w, z) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, 1), new T.MeshBasicMaterial())
    m.position.set(cx, 4.5, z)
    m.name = name
    scene.add(m)
  }
  add('dot', x, width, 0)
  add('front', frontX, frontWidth, 1)
  const cache = captureGeometry(
    { scene, pose: () => scene.updateMatrixWorld(true), surfaceRef: (o) => ({ tag: () => o.name }) },
    1,
  )
  const fit = {
    weights: new Float32Array(8).fill(1),
    ids: new Int16Array(8).fill(1, 4),
    tracks: [
      [
        { dx: 0.5, dy: 0 },
        { dx: 0, dy: 0 },
      ],
    ],
    faces: new Uint16Array(4),
  }
  const measure = () => traceVisibility(cache, camera, fit, 8, 4, 'dot')[0]
  return { cache, camera, fit, measure }
}

test('same target taps distinguish a new occlusion, a reveal and a persistent occlusion', () => {
  const lost = sceneOf(2.25, 0.5, 2.75, 0.5).measure()
  assert.deepEqual([lost.raw, lost.aligned, lost.together], [8, 0, 8])
  assert.deepEqual(lost.lostTo, [{ tag: 'front', samples: 8 }])
  assert.deepEqual(lost.gainedFrom, [])
  const gained = sceneOf(2.25, 0.5, 2.25, 0.5).measure()
  assert.deepEqual([gained.raw, gained.aligned, gained.together], [0, 8, 0])
  assert.deepEqual(gained.gainedFrom, [{ tag: 'front', samples: 8 }])
  const hidden = sceneOf(2.25, 0.5, 2.5, 2).measure()
  assert.deepEqual([hidden.raw, hidden.aligned, hidden.together], [0, 0, 0])
  assert.deepEqual(hidden.lostTo, [])
})

test('a sampling shift alone is not relative occlusion, unequal vertex offsets are not compared', () => {
  const { measure, fit } = sceneOf(2.125, 0.125, 6, 1)
  fit.tracks[0][0].dx = 0.125
  const r = measure()
  assert.deepEqual([r.raw, r.aligned, r.together], [4, 0, 0])
  assert.deepEqual(r.lostTo, [])
  fit.weights[1] = 0
  const mixed = measure()
  assert.equal(mixed.together, null)
  assert.equal(mixed.lostTo, null)
  assert.equal(mixed.status, 'mixed')
})

test('visibility requires one existing solid source and an aligned comparison', () => {
  const { cache, camera } = sceneOf(2.25, 0.5, 2.75, 0.5)
  const run = (points, opts = {}) =>
    traceSurface(cache, camera, { size: 8, space: 'aligned', loop: false, points, ...opts })
  const p = { visibility: 'dot' }
  assert.throws(() => run({ visibility: 'absent' }), /来源/)
  assert.throws(() => run({ visibility: 'dot', extra: 1 }), /visibility/)
  assert.throws(() => run({ visibility: '' }), /visibility/)
  for (const opts of [{ space: 'raw' }, { votes: true }, { anchor: 'color' }, { colorGroups: [] }])
    assert.throws(() => run(p, opts), /visibility/)
  cache.layouts[0].batches[0].sample = () => 0
  assert.throws(() => run(p), /无贴图/)
})

test('equal visible counts can hide a simultaneous reveal and occlusion', () => {
  const row = sceneOf(2.5, 1, 2.75, 0.5).measure()
  assert.equal(row.aligned, 8)
  assert.equal(row.together, 8)
  assert.deepEqual(row.lostTo, [{ tag: 'front', samples: 8 }])
  assert.deepEqual(row.lostTo, row.gainedFrom)
})
