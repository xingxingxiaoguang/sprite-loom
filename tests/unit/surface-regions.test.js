import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { regionAtlas, spans } from '../fixtures/region-atlas.js'
import { regionContrast } from '../fixtures/region-contrast.js'
import { regionEvidence } from '../fixtures/region-votes.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'

function atlas(colors, rects) {
  const points = [],
    index = []
  for (const [x, y] of rects) {
    const a = points.length
    points.push([x, 0], [y, 0], [y, 1], [x, 1])
    index.push(a, a + 1, a + 2, a, a + 2, a + 3)
  }
  const sample = { size: [colors.length, 1], uvAt: (i) => points[i], pigmentAt: (i) => colors[i] }
  const batch = { sample, start: 0, count: index.length }
  return regionAtlas({ layouts: [{ batches: [batch], faceStart: 0, count: points.length, index }] })
}
test('positive-area UV strips include a sliver and exclude zero-area neighbors', () => {
  const scan = []
  spans(
    [
      [1, 0.01],
      [4, 0.01],
      [4, 0.02],
    ],
    (...args) => scan.push(args),
  )
  spans(
    [
      [1, 0],
      [1, 2],
      [1, 1],
    ],
    (...args) => scan.push(args),
  )
  assert.deepEqual(scan, [[0, 1, 4]])
})
test('UV islands keep local representatives at an identical texel address', () => {
  const { representative, stats } = atlas(
    [12, 12, 13, 16, 16],
    [
      [0, 3],
      [2, 5],
    ],
  )
  assert.equal(stats.charts, 2)
  assert.equal(representative(1, 2), 0)
  assert.equal(representative(2, 2), 0)
  assert.equal(representative(3, 2), 3)
  assert.equal(representative(4, 2), 3)
  assert.equal(representative(5, 2), 2)
})
test('isolated pigments and distant ends of a smooth ramp cannot leak into the dominant color', () => {
  const colors = [10, 10, 10, 19, 28, 37, 180, 12]
  const { representative: r } = atlas(colors, [[0, 8]])
  assert.deepEqual(
    colors.map((_, i) => colors[r(1, i)]),
    [10, 10, 10, 10, 10, 37, 180, 12],
  )
})
test('a covering primitive blocks rear swatches even though the rear UV chart is present', () => {
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.z = 3
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  const data = new Uint8Array([90, 50, 40, 255, 90, 50, 40, 255, 93, 52, 41, 255, 96, 54, 42, 255])
  const rear = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({ map: new T.DataTexture(data, 4, 1) }),
  )
  const front = new T.Mesh(new T.PlaneGeometry(1, 2), new T.MeshBasicMaterial({ color: 0x3070f0 }))
  front.position.set(0.5, 0, 1)
  scene.add(rear, front)
  const cache = captureGeometry(
    {
      scene,
      pose: (t) => {
        front.position.x = t === 0 ? 0.5 : -0.5
        scene.updateMatrixWorld(true)
      },
    },
    2,
  )
  const pass = cacheRaster(cache, null, camera, 4, 4),
    inspect = regionEvidence(cache, camera, 4)
  for (const t of [0, 1]) {
    pass.project(t)
    pass.raster(true, (views) => {
      const { edits } = inspect(t, views)
      for (const changes of Object.values(edits)) {
        assert.equal(changes.length, t === 0 ? 0 : 8)
        for (const [q] of changes) assert.ok(q % 4 >= 2)
      }
    })
  }
})

const row = (a, b) => ({
  base: Uint32Array.from(a, (k) => 0xff000000 + k),
  pre: Uint32Array.from(b, (k) => 0xff000000 + k),
})
test('contrast rollback is uniform across occurrences, with a seam only for loops', () => {
  const frames = [row([20], [32]), row([90], [90]), row([10], [10])]
  const open = regionContrast([{ rows: frames, loop: false }], 1)
  assert.equal(open.apply(frames[0]).length, 1)
  const closed = regionContrast([{ rows: frames, loop: true }], 1)
  assert.equal(closed.apply(frames[0]).length, 0)
  assert.equal(closed.apply(row([22], [27])).length, 0)
})
test('palette vetoes propagate and preserve strong boundaries and small differences', () => {
  // A 2 -> 29 jump and a 40 -> 11 collapse cannot survive.
  const frame = row([40, 42, 80, 120], [27, 56, 95, 106])
  const { apply } = regionContrast([{ rows: [frame], loop: false }], 2)
  const after = frame.base.slice()
  for (const [q, c] of apply(frame)) after[q] = c
  assert.ok(Math.abs(after[1] - after[0]) < 18)
  assert.ok(Math.abs(after[3] - after[2]) >= 20)
  assert.ok(Math.abs(after[2] - after[0]) >= 20)
  assert.ok(Math.abs(after[3] - after[1]) >= 39)
})
test('shared palette applies one veto across clips without inventing cross-clip neighbors', () => {
  const a = row([20], [32]),
    b = row([10], [10])
  const open = regionContrast([{ rows: [a] }, { rows: [b] }], 1)
  assert.equal(open.apply(a).length, 1)
  const shared = regionContrast([{ rows: [a] }, { rows: [a, b] }], 1)
  assert.equal(shared.apply(a).length, 0)
  assert.equal(shared.known(a.base[0], a.pre[0]), true)
  assert.equal(shared.known(a.base[0], b.pre[0]), false)
})
test('transparent positions never borrow the node for opaque black', () => {
  const f = row([10, 0, 0, 0], [25, 0, 0, 0])
  for (const q of [1, 2]) f.base[q] = f.pre[q] = 0
  assert.equal(regionContrast([{ rows: [f] }], 2).apply(f).length, 1)
})

test('a minified ramp distinguishes grouping visible votes from remapping their winner', () => {
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.z = 3
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  const ramp = Array.from({ length: 14 }, (_, i) => [40 + i * 8, 50, 50, 255])
  scene.add(
    new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.MeshBasicMaterial({
        map: new T.DataTexture(Uint8Array.from(ramp.flat()), 14, 1),
      }),
    ),
  )
  const cache = captureGeometry(
    {
      scene,
      pose() {
        scene.updateMatrixWorld(true)
      },
    },
    1,
  )
  const pass = cacheRaster(cache, null, camera, 1, 4)
  const inspect = regionEvidence(cache, camera, 1)
  pass.project(0)
  pass.raster(true, (views) => {
    assert.equal(views.refined[0], 16)
    assert.equal(views.automatic.color[0] & 255, 88)
    const { edits } = inspect(0, views)
    assert.deepEqual(edits.post, [])
    assert.deepEqual(
      edits.pre.map(([q, c]) => [q, c & 255]),
      [[0, 64]],
    )
  })
})
