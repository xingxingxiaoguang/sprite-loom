import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { traceVisibility } from '../../src/pipeline/render/visibility.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { contactPass } from '../fixtures/contact.js'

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

// A painted patch just in front of an inclined surface. The patch snaps
// by half a cell. One side of the underlying surface is in a transition.
function contactScene({ front = 10, z = 1, shift = -0.5, position = 2.75, back = false } = {}) {
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(0, 8, 8, 0, 0.1, 16)
  camera.position.z = 8
  camera.updateMatrixWorld()
  function add(tag, cx, width, z, color) {
    const m = new T.Mesh(new T.PlaneGeometry(width, 1), new T.MeshBasicMaterial({ color }))
    m.name = tag
    m.position.set(cx, 4.5, z)
    scene.add(m)
    return m
  }
  const surface = add('skin', 3, 4, 0, 0xdda855)
  const vertices = surface.geometry.attributes.position
  for (let i = 0; i < vertices.count; i++) vertices.setZ(i, (back ? 1 : -1) * (vertices.getX(i) + 0.5))
  add('dot', position, 0.5, 0, 0x112233)
  add('hand', front, 0.5, z, 0x22aa44)
  const cache = captureGeometry(
    { scene, pose: () => scene.updateMatrixWorld(true), surfaceRef: (o) => ({ tag: () => o.name }) },
    1,
  )
  const fit = {
    weights: new Float32Array(12).fill(1),
    ids: new Int16Array(12).fill(1, 4, 8),
    faces: new Uint16Array(6),
    tracks: [
      [
        { dx: 0, dy: 0 },
        { dx: shift, dy: 0 },
      ],
    ],
  }
  // The far edge moves at half strength. It is outside the marked footprint.
  fit.ids[1] = fit.ids[3] = 1
  fit.weights[1] = fit.weights[3] = 0.5
  return { cache, fit, camera }
}

function compareContact(opts, mutate = () => {}) {
  const { cache, fit, camera } = contactScene(opts)
  mutate(fit)
  const expected = structuredClone(fit)
  const probe = contactPass(cache, fit, camera, 8, ['dot'], 'skin')
  let result
  probe(0, ({ base, local, uniform, stats }) => {
    const dots = ({ grid: g }) =>
      Array.from(g.faces, (f, k) => Number(f && g.tags[k] === 'dot')).reduce((a, b) => a + b, 0)
    assert.deepEqual(local.automatic.cover, base.automatic.cover)
    const edits = []
    for (let q = 0; q < 64; q++) if (base.automatic.color[q] !== local.automatic.color[q]) edits.push(q)
    result = { before: dots(base), after: dots(local), reference: uniform && dots(uniform), edits, stats }
  })
  assert.deepEqual(fit, expected)
  return result
}

test('contact restores visibility at the patch without moving a support edge', () => {
  const r = compareContact()
  assert.equal(r.before, 0)
  assert.equal(r.after, 8)
  assert.equal(r.reference, 8)
  assert.deepEqual(r.edits, [26])
  const reverse = compareContact({ back: true })
  assert.equal(reverse.before, 8)
  assert.equal(reverse.after, 0)
  assert.equal(reverse.reference, 0)
})

test('contact cannot replace an occluder in either motion frame, including a hidden third surface', () => {
  for (const front of [{ front: 2.25 }, { front: 2.25, z: 0.05 }, { front: 2.75 }]) {
    const r = compareContact(front)
    assert.equal(r.after, 0)
    assert.deepEqual(r.edits, [])
  }
  const mixed = compareContact({}, (fit) => {
    fit.weights[4] = 0
  })
  assert.equal(mixed.stats.status, 'mixed')
  assert.deepEqual(mixed.edits, [])
})

test('a partial change leaves the entire pixel alone when a third source wins the vote', () => {
  const r = compareContact({ front: 2.125 }, (fit) => {
    fit.ids.fill(2, 8)
    fit.tracks[0].push({ dx: 0.5, dy: 0 })
  })
  assert.equal(r.stats.blocked, 4)
  assert.equal(r.after, 0)
  assert.deepEqual(r.edits, [])
})
