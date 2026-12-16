import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster, light } from '../../src/pipeline/render/raster.js'
import { toneEvidence, selectTones, winnerPigment } from '../fixtures/tone-selection.js'

// The same triangle changes either its projected position or only its
// shading normals. At 4x4 both experiments cast exactly the same votes.
function ramp(mode = 'shift', loop = false, extra) {
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  const geo = new T.BufferGeometry()
  const xs = [-2, 12, -2]
  geo.setAttribute('position', new T.Float32BufferAttribute([-2, -2, 0, 12, -2, 0, -2, 12, 0], 3))
  const normal = new T.Float32BufferAttribute(new Float32Array(9), 3)
  geo.setAttribute('normal', normal)
  const mat = new T.MeshBasicMaterial({ color: 0xc87845 })
  const mesh = new T.Mesh(geo, mat)
  scene.add(mesh)
  // At the middle pose this subpixel triangle sits exactly over the
  // projected anchor (1.375 + .13, 1.375), between all 4x4 taps.
  const blocker = new T.Mesh(
    new T.BufferGeometry().setAttribute(
      'position',
      new T.Float32BufferAttribute([1.49, 2.61, 1, 1.52, 2.61, 1, 1.505, 2.64, 1], 3),
    ),
    mat,
  )
  if (extra === 'occlusion') scene.add(blocker)
  const side = new T.Vector3(0, 1, 0).cross(light).normalize()
  function pose(u) {
    const on = Math.round(u * 3) === 1
    blocker.position.x = on ? 0 : 8
    mesh.position.x = on && mode === 'shift' ? 0.13 : 0
    if (mode === 'combined' && u > 0.5) mesh.position.x = 0.16
    for (const [i, x] of xs.entries()) {
      const edge = on && mode === 'turn' ? 1.47 : 1.34
      const dot = 0.22 + (mode === 'combined' ? x - (u === 0 ? 1.66 : 1.34) : edge - x) * 0.05
      const v = side
        .clone()
        .multiplyScalar(Math.sqrt(1 - dot * dot))
        .addScaledVector(light, dot)
      normal.setXYZ(i, v.x, v.y, v.z)
    }
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, pose }, 3)
  if (extra === 'texture') {
    const batch = cache.layouts[0].batches[0]
    // A color collision in the lit image does not join two pigments.
    batch.sample = (a, b, c, r, u, w, j) => batch.ramp[j]
    batch.sample.source = (a, b, c, r, u) => ({ color: 14 * u - 2 < 1.5 ? '#553322' : '#563322' })
  }
  const raster = cacheRaster(cache, null, camera, 4, 4)
  const collect = toneEvidence(cache, camera, 4)
  const frames = cache.positions.map((_, t) => {
    raster.project(t)
    let frame
    raster.raster(true, (views) => {
      frame = collect(t, views)
    })
    return frame
  })
  return { frames, ...selectTones(frames, 4, loop) }
}
function labels(run, key, q = 5) {
  return run.frames.map((f, t) => {
    const c = f.cells.get(q)
    return (new Map(run.edits[t][key]).get(q) ?? c.color) === c.high
  })
}
test('identical screen votes distinguish a subpixel shift from one frame of real light', () => {
  const drift = ramp(),
    flash = ramp('turn')
  for (const run of [drift, flash]) {
    assert.deepEqual(
      run.frames.map((f) => f.cells.get(5).bright),
      [4, 8, 4],
    )
    assert.deepEqual(labels(run, 'base'), [false, true, false])
    assert.deepEqual(labels(run, 'blind'), [false, false, false])
  }
  assert.deepEqual(labels(drift, 'guarded'), [false, false, false])
  assert.deepEqual(labels(flash, 'guarded'), [false, true, false])
  assert.equal(flash.edits.flatMap((e) => e.guarded).length, 0)
})
test('no crossing an occlusion or material change, no new shade in a single-band cell', () => {
  const { frames, edits } = ramp()
  assert.ok(edits[1].guarded.length)
  for (const [q] of edits[1].guarded) assert.equal(q % 4, 1)
  for (const change of [{ id: -1 }, { pigment: 'different' }, { face: 99 }]) {
    const c = frames[0].cells.get(5)
    frames[0].cells.set(5, { ...c, ...change })
    assert.equal(new Map(selectTones(frames, 4, false).edits[1].guarded).has(5), false)
    frames[0].cells.set(5, c)
  }
})
test('only actual loops have a temporal edge at the seam', () => {
  const open = ramp(),
    closed = ramp('shift', true)
  assert.equal(open.links.has(open.frames[2].cells.get(5)), false)
  assert.equal(closed.links.get(closed.frames[2].cells.get(5)), closed.frames[0].cells.get(5))
})

test('an intervening triangle missed by every grid tap breaks the moving correspondence', () => {
  const run = ramp('shift', false, 'occlusion')
  assert.deepEqual(
    run.frames.map((f) => f.cells.get(5).bright),
    [4, 8, 4],
  )
  assert.ok(!run.links.has(run.frames[0].cells.get(5)))
  assert.deepEqual(labels(run, 'guarded'), [false, true, false])
})
test('different source pigments lock a pixel even when their displayed ramps collide', () => {
  const run = ramp('shift', false, 'texture')
  assert.equal(run.frames[1].cells.has(5), false)
  assert.deepEqual(run.edits[1].guarded, [])
})
test('if either band lacks a fixed swatch the frame stays on the original palette', () => {
  const { frames } = ramp()
  frames[1].fixed.delete(frames[1].cells.get(5).low)
  assert.deepEqual(selectTones(frames, 4, false).edits[1].guarded, [])
})

test('a real turn followed by a phase shift retains the duration of the displayed highlight', () => {
  const run = ramp('combined')
  assert.deepEqual(labels(run, 'base'), [false, true, false])
  assert.deepEqual(labels(run, 'guarded'), [false, true, true])
  assert.deepEqual(labels(run, 'span'), [false, true, false])
  assert.deepEqual(labels(ramp(), 'span'), [false, false, false])
  assert.deepEqual(labels(ramp('turn'), 'span'), [false, true, false])
})

test('equal neighboring labels cannot split at the seam under opposing spatial pressure', () => {
  // Two 9/16 highlights straddle the seam. Only their spatial surroundings
  // disagree. The other frames contain the dark shade alone.
  const frames = [9, 0, 0, 9].map((bright, t) => {
    function cell(q, count) {
      const taps = Array.from({ length: 16 }, (_, i) => ({
        a: i < count ? 4 : 0,
        b: 0,
        c: 0,
        w: [1, 0, 0],
        band: i < count ? 3 : 2,
      }))
      return {
        q,
        t,
        id: 1,
        pigment: 1,
        face: 1,
        taps,
        bright: count,
        min: count === 16 ? 3 : 2,
        max: count ? 3 : 2,
        high: count ? 20 : 10,
        low: count === 16 ? 20 : 10,
        color: count > 8 ? 20 : 10,
      }
    }
    const cells = new Map([[4, cell(4, bright)]])
    for (const q of [3, 5, 7]) cells.set(q, cell(q, t === 0 ? 16 : 0))
    return { cells, fixed: new Set([10, 20]), match: (c) => cells.get(c.q), v: [0, 0, 0, 0.4, 0, 0, 0, 0.8] }
  })
  const { edits } = selectTones(frames, 3, true)
  const colors = (k) => frames.map((f, t) => new Map(edits[t][k]).get(4) ?? f.cells.get(4).color)
  assert.deepEqual(colors('span'), [20, 10, 10, 10])
  assert.equal(colors('run')[0], colors('run')[3])
  assert.deepEqual(labels(ramp(), 'run'), [false, false, false])
  assert.deepEqual(labels(ramp('combined'), 'run'), [false, true, false])
})

test('a mixed cell can use only the unambiguous winner pigment, including its other shade', () => {
  const a = { color: 1, base: 'a' },
    b = { color: 2, base: 'a' },
    c = { color: 3, base: 'c' }
  assert.deepEqual(winnerPigment([c, a, b], 1), [a, b])
  assert.equal(winnerPigment([a, b, { ...c, color: 1 }], 1), null)
  assert.equal(winnerPigment([a, b, { ...c, color: 2 }], 1), null)
  assert.equal(winnerPigment([a, c], 2), null)
})
