import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'

// World X/Y project to (x, 16-y). The center-first 4x4 sample in cell
// (5,10) is (5.375,10.375) on a triangle with a 10-unit base and height.
function fixture({ skin = false } = {}) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 16, 16, 0, 0.1, 40)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([2, 2, 0, 12, 2, 0, 2, 12, 0], 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2))
  const map = new T.DataTexture(new Uint8Array([202, 125, 56, 255]), 1, 1)
  const material = new T.MeshBasicMaterial({ map })
  const body = skin ? new T.SkinnedMesh(geo, material) : new T.Mesh(geo, material)
  const bone = new T.Bone()
  if (skin) {
    const root = new T.Bone()
    geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], 4))
    geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0], 4))
    root.add(bone)
    body.add(root)
    body.bind(new T.Skeleton([root, bone]))
  }
  const blocker = new T.Mesh(geo, material)
  scene.add(body, blocker)
  function pose(t) {
    const i = Math.round(t * 8)
    body.position.set(i === 1 ? 1.75 : i === 2 ? 15 : i === 5 ? 20 : 0, i === 1 ? -0.5 : 0, 0)
    body.rotation.z = i === 2 ? Math.PI / 2 : 0
    body.scale.x = i === 6 ? 0 : 1
    bone.position.x = i === 1 ? 2 : 0
    blocker.position.set(i === 3 || i === 7 ? 0 : 24, 0, i === 7 ? 0 : 1)
    scene.updateMatrixWorld(true)
  }
  return { cache: captureGeometry({ scene, pose }, 8), camera }
}
const point = { frame: 1, x: 5, y: 10 }
function trace({ cache, camera }, points, loop = false) {
  return traceSurface(cache, camera, { size: 16, loop, points })
}
function near(a, b) {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 0.001, a + ' vs ' + b)
}

test('a real subpixel sample follows translation and rotation, distinguishes identical occluders and releases on reveal', () => {
  const [r] = trace(fixture(), [{ ...point, targets: [2, 3, 4, 5, 6, 7, 8] }])
  assert.equal(r.source.status, 'visible')
  assert.equal(r.source.face, 1)
  near(r.source.position, [5.375, 10.375])
  near(r.source.barycentric, [0.3, 0.3375, 0.3625])
  assert.deepEqual(
    r.targets.map((p) => p.status),
    ['visible', 'visible', 'occluded', 'visible', 'outside', 'uncertain', 'uncertain'],
  )
  near(r.targets[0].position, [7.125, 10.875])
  near(r.targets[1].position, [9.375, 10.625])
  assert.equal(r.targets[2].occluder, 2)
  assert.equal(r.targets[2].pixel.color, r.source.pixel.color)
  assert.equal(r.targets[3].pixel.face, 1)
  assert.equal(r.targets[4].pixel, undefined)
  assert.equal(r.targets[5].reason, 'degenerate')
  assert.equal(r.targets[6].reason, 'depth-tie')
})
test('the material point follows individually skinned vertices', () => {
  const [r] = trace(fixture({ skin: true }), [point])
  assert.deepEqual(
    r.targets.map((t) => t.frame),
    [2],
  )
  near(r.targets[0].position, [7.125 + 0.3375 + 2 * 0.3625, 10.875])
  assert.equal(r.targets[0].status, 'visible')
})
test('loop seams are explicit, blank and ambiguous origins have no continuation', () => {
  const f = fixture()
  const probes = [point, { ...point, frame: 8 }, { ...point, x: 15 }]
  const [start, end, blank] = trace(f, probes)
  assert.deepEqual(
    start.targets.map((t) => t.frame),
    [2],
  )
  assert.equal(end.source.status, 'uncertain')
  assert.equal(blank.source.status, 'empty')
  assert.deepEqual([end.targets, blank.targets], [[], []])
  const [loop] = trace(f, [point], true)
  assert.deepEqual(
    loop.targets.map((t) => t.frame),
    [8, 2],
  )
  assert.equal(loop.targets[0].status, 'uncertain')
  const [explicit] = trace(f, [{ ...point, targets: [8] }])
  assert.equal(explicit.targets[0].adjacent, false)
})

test('a subpixel occluder between sample centers hides the exact point', () => {
  const { cache, camera } = fixture()
  // Move the projected point to x=5.5, between the two central sample columns.
  const target = cache.positions[1]
  target.set([2.125, 2, 0, 12.125, 2, 0, 2.125, 12, 0, 5.47, 4, 1, 5.53, 4, 1, 5.5, 7, 1])
  const [r] = trace({ cache, camera }, [point])
  assert.equal(r.targets[0].status, 'occluded')
  assert.equal(r.targets[0].occluder, 2)
  assert.equal(r.targets[0].pixel.face, 1)
  assert.equal(r.targets[0].pixel.faceCount, 1)
  assert.equal(r.targets[0].pointColor, undefined)
})

test('surface inspection leaves raw and aligned RGBA, coverage and labels intact', () => {
  const { cache, camera } = fixture()
  const fit = fitRegions(cache, camera, 16)
  const pass = cacheRaster(cache, fit, camera, 16, 4, fit.faces)
  for (const space of ['raw', 'aligned']) {
    const aligned = space === 'aligned'
    pass.project(1)
    const before = pass.raster(aligned)
    const [first, second] = traceSurface(cache, camera, {
      size: 16,
      loop: false,
      space,
      votes: true,
      points: [point, point],
    })
    assert.deepEqual(first, second)
    const observed = pass.raster(aligned, ({ sample, tile }) => {
      assert.deepEqual(sample, before)
      for (const s of [4, 8, 16, 32]) {
        const dense = cacheRaster(cache, fit, camera, 16, s)
        dense.project(1)
        dense.raster(aligned, ({ grid }) => {
          for (const [x, y] of [
            [5, 10],
            [4, 5],
            [11, 11],
            [15, 15],
          ]) {
            const local = tile(x, y, s)
            for (let i = 0; i < s * s; i++) {
              const k = (y * s + Math.floor(i / s)) * 16 * s + x * s + (i % s)
              assert.equal(local.faces[i], grid.faces[k])
              assert.equal(local.depth[i], grid.depth[k])
              if (local.faces[i]) assert.equal(local.rgba[i], grid.rgba[k])
            }
          }
        })
      }
    })
    assert.deepEqual(observed, before)
  }
})

test('manual pairs preserve input order and distinguish a seam from a jump', () => {
  const f = fixture()
  // Move the identical overlap away for this seam check.
  f.cache.positions[7] = f.cache.positions[0]
  const last = { ...point, frame: 8 }
  const [single] = trace(f, [last])
  assert.deepEqual(
    single.targets.map((t) => t.frame),
    [7],
  )
  const [loop] = trace(f, [last], true)
  assert.deepEqual(
    loop.targets.map((t) => t.frame),
    [7, 1],
  )
  const [a, b] = trace(
    f,
    [
      { ...point, targets: [5, 2, 3] },
      { ...last, targets: [2, 1, 5] },
    ],
    true,
  )
  assert.deepEqual(
    a.targets.map((t) => t.frame),
    [5, 2, 3],
  )
  assert.deepEqual(
    b.targets.map((t) => t.adjacent),
    [false, true, false],
  )
  assert.deepEqual(
    b.targets.map((t) => t.frame),
    [2, 1, 5],
  )
  for (const query of [{ x: 16 }, { frame: 0 }, { targets: [1, 1] }, { targets: [9] }, { typo: 0 }]) {
    assert.throws(() => trace(f, [{ ...point, ...query }]))
  }
})

test('a minority of covered samples cannot authorize a displayed color track', () => {
  const { cache, camera } = fixture()
  cache.positions[0].set([5.1, 5, 0, 5.3, 5, 0, 5.1, 6, 0])
  const [r] = traceSurface(cache, camera, { size: 16, loop: false, anchor: 'color', points: [point] })
  assert.equal(r.source.reason, 'below-coverage')
  assert.equal(r.source.pixel.color, null)
  assert.ok(r.source.pixel.coverage > 0)
  assert.deepEqual(r.targets, [])
})

test('a point exactly on an edge is not an interior reference', () => {
  const { cache, camera } = fixture()
  cache.positions[0].set([2, 2, 0, 9, 2, 0, 2, 9, 0])
  const [r] = trace({ cache, camera }, [point])
  assert.equal(r.source.reason, 'edge')
  assert.deepEqual(r.targets, [])
})
