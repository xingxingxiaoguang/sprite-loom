import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { resolvePixels } from '../../src/pipeline/render/resolve.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'

// Two adjacent triangles share one draw call but not a UV edge. The left
// island projects 16 texels per pixel. The gutter and right island can be
// repainted independently, including while the seam is moving inside a tap.
function stripeSeam(repeat = 1) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-4, -10, 0, 2, -10, 0, 2, 22, 0, 2, -10, 0, 8, -10, 0, 2, 22, 0], 3),
  )
  geometry.setAttribute(
    'uv',
    new T.Float32BufferAttribute([0, 0, 0.75, 0, 0.75, 1, 0.875, 0, 1, 0, 0.875, 1], 2),
  )
  const data = new Uint8Array(128 * 4)
  const map = new T.DataTexture(data, 128, 1)
  map.repeat.x = repeat
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map }))
  scene.add(mesh)
  function pose(t) {
    mesh.position.x = Math.round(t * 4) / 16
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, pose }, 4)
  const pass = cacheRaster(cache, null, camera, 4, 4)
  function render(frame, guard, right, highlight = false) {
    for (let i = 0; i < 128; i++) {
      const shade = i % 4 === 2 || highlight ? 255 : 0
      data.set(i < 96 ? [shade, shade, shade, 255] : i < 112 ? guard : right, 4 * i)
    }
    pass.project(frame)
    let whites
    const result = pass.raster(false, ({ tile }) => {
      // Count unfiltered samples at equal screen positions, independently of
      // the final selector. Only the density changes between these grids.
      whites = [4, 16].map((s) => tile(0, 0, s).rgba.filter((c) => c === 0xffffffff).length)
    })
    return { ...result, whites }
  }
  return { render, cache, camera }
}

test('a moving UV seam isolates paint while coarse taps miss or overcount a quarter-white texture', () => {
  const { render } = stripeSeam()
  const red = [255, 0, 0, 255],
    green = [0, 255, 0, 255],
    blue = [0, 0, 255, 255]
  for (let t = 0; t < 4; t++) {
    const frame = render(t, green, red)
    const changed = render(t, red, blue)
    assert.deepEqual(frame.whites, [t === 0 ? 16 : 0, 64])
    assert.equal(frame.color[0], 0xff000000, 'three quarters black at phase ' + t)
    for (let y = 0; y < 4; y++) {
      const i = y * 4
      assert.equal(frame.color[i], changed.color[i])
      assert.equal(frame.color[i + 1], changed.color[i + 1])
      assert.equal(frame.color[i + 2], 0xff0000ff)
      assert.equal(changed.color[i + 2], 0xffff0000)
      assert.deepEqual([...frame.face.slice(i, i + 4)], [1, 1, 2, 2])
    }
    assert.deepEqual(frame.cover, new Float32Array(16).fill(1))
  }
  const pulse = [false, true, false].map((on) => render(1, green, red, on))
  assert.deepEqual(
    pulse.map((p) => p.whites[1]),
    [64, 256, 64],
  )
  assert.equal(pulse[1].color[0], 0xffffffff)
  assert.notEqual(pulse[0].color[0], pulse[1].color[0])
  assert.equal(pulse[0].color[0], pulse[2].color[0])
})

test('minification preserves the visible area of each color even after a unanimous coarse vote', () => {
  const { render, cache, camera } = stripeSeam()
  render(0, [0, 255, 0, 255], [255, 0, 0, 255])
  const [{ source }] = traceSurface(cache, camera, {
    size: 4,
    loop: false,
    anchor: 'color',
    votes: true,
    points: [{ frame: 1, x: 0, y: 0 }],
  })
  const { votes, color } = source.pixel
  assert.equal(votes.base.ranking[0].exact, 16)
  assert.equal(votes.base.ranking[0].color, '#ffffff')
  assert.equal(votes.used, 'fine')
  assert.equal(votes.base.minified, true)
  assert.deepEqual(votes.base.bands, [2])
  assert.deepEqual(
    votes.reference.map((round) => round.grid),
    [32, 64],
  )
  assert.equal(source.density, 16)
  assert.equal(source.pointColor, color)
  assert.deepEqual(
    votes.fine.ranking.map((c) => [c.color, c.exact, c.support]),
    [
      ['#000000', 192, 9216],
      ['#ffffff', 64, 3072],
    ],
  )
})

test('the footprint follows the UV transform and uses the two-texel boundary per coarse tap', () => {
  for (const [repeat, expected] of [
    [0.49, 4],
    [0.5, 16],
  ]) {
    const { render, cache, camera } = stripeSeam(repeat)
    const white = [255, 255, 255, 255]
    render(0, white, white, true)
    const [{ source }] = traceSurface(cache, camera, {
      size: 4,
      loop: false,
      anchor: 'color',
      votes: true,
      points: [{ frame: 1, x: 0, y: 0 }],
    })
    assert.equal(source.density, expected)
    assert.equal(source.pixel.votes.base.minified, expected === 16)
    assert.equal(source.pointColor, '#ffffff')
  }
})

test('mixed light keeps the original ballot even when the displayed shades coincide', () => {
  const resolve = resolvePixels(1, 4, { primitive: [0, 1, 2], textured: [false, true, true] })
  const white = 0xffffffff,
    black = 0xff000000
  const faces = new Uint32Array(16).fill(1)
  const rgba = new Uint32Array(16).fill(white)
  const bands = new Uint8Array(16).fill(2)
  bands[0] = 3
  const grid = { faces, rgba, bands, minified: [0, 1, 1] }
  const resample = (expected) => (mask, density) => {
    assert.equal(density, expected)
    assert.equal(mask[0], expected)
    return { faces: new Uint32Array(density ** 2).fill(1), rgba: new Uint32Array(density ** 2).fill(black) }
  }
  assert.equal(resolve(grid, () => assert.fail('unnecessary resampling')).color[0], white)
  rgba.fill(black, 8)
  assert.equal(resolve(grid, resample(8)).color[0], black)
  // A different primitive in the corner cannot veto the winner's texture footprint.
  faces[0] = 2
  assert.equal(resolve(grid, resample(16)).color[0], black)
  // Dense samples can all hit the occluder. Never replace the original
  // primitive's white majority with another primitive's black.
  rgba.fill(white)
  const miss = resolve(grid, (mask, density) => {
    const detail = resample(16)(mask, density)
    detail.faces.fill(2)
    return detail
  })
  assert.equal(miss.color[0], white)
  assert.equal(miss.face[0], 1)
})

// One triangle spans the pixel. Its second barycentric weight is x / 3.
// Keep the white quarter fixed and split the gold into three equal stripes.
function paintedPixel() {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 3, 0, 0, 0, 3, 0], 3))
  scene.add(new T.Mesh(geometry, new T.MeshBasicMaterial()))
  const cache = captureGeometry({ scene, pose() {} }, 2)
  return (colors) => {
    cache.layouts[0].batches[0].sample = (a, b, c, u, v) => colors[Math.floor(3 * v * colors.length)]
    const [result] = traceSurface(cache, camera, {
      size: 1,
      loop: false,
      votes: true,
      points: [{ frame: 1, x: 0, y: 0 }],
    })
    return result.source.pixel
  }
}

test('one white quarter competes with solid or split gold at identical visible coverage', () => {
  const paint = paintedPixel()
  const white = 0xffffffff,
    gold = 0xff2376a7
  const solid = paint([white, gold, gold, gold])
  const split = paint([white, gold - 4, gold, gold + 4])
  assert.equal(solid.coverage, 1)
  assert.equal(split.coverage, 1)
  assert.equal(solid.color, '#a77623')
  assert.equal(split.color, solid.color)
  assert.ok(solid.votes && split.votes, 'missing candidate evidence')
  const counts = (round) => round.ranking.map((c) => [c.color, c.exact, c.support])
  assert.equal(solid.votes.base.reason, 'majority')
  assert.deepEqual(counts(solid.votes.base), [
    ['#a77623', 12, 576],
    ['#ffffff', 4, 192],
  ])
  assert.equal(split.votes.base.exactWinner, '#a37623')
  assert.deepEqual(counts(split.votes.base), [
    ['#a77623', 4, 544],
    ['#a37623', 4, 528],
    ['#ab7623', 4, 528],
    ['#ffffff', 4, 192],
  ])
  const fine = split.votes.fine
  assert.equal(fine.grid, 8)
  assert.equal(fine.reason, 'support')
  assert.deepEqual(counts(fine), [
    ['#a77623', 16, 2176],
    ['#a37623', 16, 2112],
    ['#ab7623', 16, 2112],
    ['#ffffff', 16, 768],
  ])
  assert.deepEqual(fine.margin, { delta: 64, max: 3072 })
  assert.equal(split.votes.phases.strong, 0)
  assert.equal(solid.votes.fine, undefined)
})

test('texture phase alone can reverse even a unanimous vote, while a genuine flat color is invariant', () => {
  const paint = paintedPixel()
  const white = 0xffffffff,
    black = 0xff000000
  const flat = paint([white])
  // Every 4x4 center is on a bright stripe. Its actual footprint is only 1/4 white.
  const stripes = paint(Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? white : black)))
  assert.equal(stripes.color, flat.color)
  assert.deepEqual(stripes.votes.base, flat.votes.base)
  assert.equal(flat.votes.phases.strong, 0)
  assert.deepEqual(stripes.votes.phases, { count: 64, strong: 48, maxDelta: 255, matched: 1024, total: 1024 })
  for (const round of stripes.votes.reference) {
    assert.equal(round.ranking[0].color, '#000000')
    assert.equal(round.ranking[0].exact, (3 * round.grid ** 2) / 4)
  }
  assert.equal(paint([black, white, white, black]).votes.fine.reason, 'center')
  assert.equal(paint([black, black, white, white]).votes.fine.reason, 'order')
})

test('a one-frame highlight from a nearer primitive keeps its own votes, even for identical paint', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const root = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  root.position.set(0.5, 0.5, 0)
  const glint = new T.Mesh(new T.PlaneGeometry(0.5, 1), new T.MeshBasicMaterial())
  scene.add(root, glint)
  function pose(t) {
    glint.position.set(0.25, 0.5, Math.round(t * 3) === 1 ? 1 : -1)
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, pose }, 3)
  const rootPaint = cache.layouts[0].batches[0]
  const light = cache.layouts[1].batches[0]
  light.sample = () => 0xffffffff
  for (const color of [0xff000000, 0xffffffff]) {
    rootPaint.sample = () => color
    const probes = traceSurface(cache, camera, {
      size: 1,
      loop: false,
      votes: true,
      points: [1, 2, 3].map((frame) => ({ frame, x: 0, y: 0 })),
    })
    const [before, middle, after] = probes.map((p) => p.source.pixel)
    assert.deepEqual(before, after)
    assert.equal(before.color, color === 0xffffffff ? '#ffffff' : '#000000')
    assert.equal(middle.color, '#ffffff')
    assert.equal(middle.votes.batch, 2)
    for (const round of [middle.votes.base, ...middle.votes.reference]) {
      const half = round.grid ** 2 / 2
      assert.deepEqual(round.batches, [
        { id: 2, hits: half },
        { id: 1, hits: half },
      ])
      assert.equal(round.ranking[0].exact, half)
      assert.ok(round.ranking[0].faces.every((f) => f > 2))
      assert.equal(round.margin, null)
    }
    assert.equal(middle.votes.phases.strong, 0)
  }
})

test('subsample-width strips missing the refined grid fall back to the base ballot', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const geometry = new T.BufferGeometry()
  const vertices = []
  for (const x of [0.125, 0.375, 0.625, 0.875]) {
    const a = x - 0.025,
      b = x + 0.025
    vertices.push(a, 0, 0, b, 0, 0, a, 1, 0, b, 0, 0, b, 1, 0, a, 1, 0)
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  scene.add(new T.Mesh(geometry, new T.MeshBasicMaterial()))
  const cache = captureGeometry({ scene, pose() {} }, 2)
  cache.layouts[0].batches[0].sample = (i) => (i < 24 ? 0xff000000 : 0xffffffff)
  const [r] = traceSurface(cache, camera, {
    size: 1,
    loop: false,
    votes: true,
    anchor: 'color',
    points: [{ frame: 1, x: 0, y: 0 }],
  })
  const { votes } = r.source.pixel
  assert.equal(votes.base.covered, 16)
  assert.equal(votes.fine.reason, 'miss')
  assert.equal(votes.used, 'base')
  assert.equal(votes.sources.length, 1)
  assert.equal(votes.sources[0].exact, 8)
  assert.deepEqual(votes.sources[0].nearest, [1, 1])
  assert.equal(r.source.pixel.grid, 4)
  assert.equal(r.source.pixel.color, '#000000')
  assert.equal(votes.reference[1].covered, 256)
})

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
