import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { findBands } from '../../src/pipeline/render/bands.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import {
  boundaries,
  classifyPair,
  collateral,
  contrast,
  edges,
  loss,
  nearby,
  studyStructure,
  verifyPair,
} from '../fixtures/structure.js'

const dark = '#181818',
  light = '#eeeeee'
test('lightness has a direction, and chromatic separation survives similar lightness', () => {
  const a = contrast('#ff0000', '#888888')
  assert.ok(Math.abs(a.light) < 0.01 && a.chroma > 0.25)
  assert.ok(Math.abs(contrast('#000000', '#ffffff').light - 1) < 1e-6)
  assert.equal(loss(0.2, -0.3), 'reversed')
  assert.equal(loss(-0.2, -0.1), 'weakened')
  assert.equal(loss(0.08, 0), false)
})

function motion() {
  const track = (tag, x, color) =>
    [0, 1, 2].map((t) => ({
      x: x + t,
      y: 1,
      q: 6 + x + t,
      frame: t + 1,
      status: 'visible',
      origin: tag,
      tag,
      tags: [tag],
      color,
      pointColor: color,
    }))
  const a = track('a', 0, dark),
    b = track('b', 1, light)
  b[1].color = dark
  return [a, b]
}

test('a moving pair must retain both visible sources, adjacency, lighting and endpoints', () => {
  const [a, b] = motion()
  assert.equal(classifyPair(a, b), 'weakened')
  for (const [change, expected] of [
    [{ status: 'occluded' }, 'visibility'],
    [{ status: 'uncertain' }, 'visibility'],
    [{ x: 1 }, 'separated'],
    [{ x: 5 }, 'separated'],
    [{ tags: ['other'] }, 'source'],
    [{ pointColor: dark }, 'lighting'],
    [{ color: light }, 'retained'],
  ])
    assert.equal(classifyPair(a, [b[0], { ...b[1], ...change }, b[2]]), expected)
  b[2].color = dark
  assert.equal(classifyPair(a, b), 'end')
})

test('nearby evidence requires a common displacement, both colors and both original sources', () => {
  const [a, b] = motion(),
    mid = [a[1], b[1]]
  const cells = new Array(36)
  cells[1] = a[0]
  cells[2] = { ...b[0], tags: ['other'] }
  assert.equal(nearby(cells, 6, mid), null)
  cells[2] = b[0]
  assert.deepEqual(nearby(cells, 6, mid), [0, -1])
  cells[2] = b[1]
  cells[14] = b[2]
  assert.equal(nearby(cells, 6, mid), null)
})

test('a dense vote cannot restore an edge just by changing to another source with the same color', () => {
  const [a, b] = motion(),
    event = a.map((p, t) => [p, b[t]])
  const wanted = event.map((row) => new Map(row.map((p) => [p.q, { color: p.pointColor, tags: p.tags }])))
  const check = () => verifyPair(event, [{}, { cells: [] }, {}], 6, wanted).result
  assert.equal(check(), 'restored')
  wanted[1].get(b[1].q).tags = ['other']
  assert.equal(check(), 'changed')
  wanted[1].set(b[1].q, b[1])
  assert.equal(check(), 'same')
})

test('corners connect a material boundary without wrapping rows or joining an unrelated surface', () => {
  const a = { tag: 'a', color: dark, base: dark },
    b = { tag: 'b', color: dark, base: light }
  const cells = [a, a, b, a, b, b, { ...b, tag: 'c' }, null, null]
  const frame = { cells, ...edges(cells, 3) }
  assert.equal(frame.outline, 12)
  assert.deepEqual(
    boundaries(frame, 3).map((g) => g.length),
    [3, 1],
  )
  cells[4] = { ...b, color: light }
  assert.deepEqual(collateral(cells, 3, 3, light), [4])
  cells[2] = { ...b, color: light }
  assert.deepEqual(collateral(cells, 3, 3, light), [4])
})

test('a known two-tone plate agrees with its independent RGBA, motion tracks and dense votes', () => {
  const n = 6,
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10),
    scene = new T.Scene()
  camera.position.z = 4
  camera.updateMatrixWorld()
  for (const [x, color] of [
    [1.5, dark],
    [4.5, light],
  ]) {
    const part = new T.Mesh(new T.PlaneGeometry(3, n), new T.MeshBasicMaterial({ color }))
    part.position.set(x, 3, 0)
    scene.add(part)
  }
  const cache = captureGeometry(
    {
      scene,
      pose: () => scene.updateMatrixWorld(true),
      surfaceRef: (o, m) => ({ tag: () => o.position.x.toString(), base: '#' + m.color.getHexString() }),
    },
    3,
  )
  const bytes = Buffer.alloc(n * n * 4)
  for (let q = 0; q < n * n; q++) bytes.write((q % n < 3 ? dark : light).slice(1) + 'ff', 4 * q, 4, 'hex')
  const pack = {
    manifest: { size: n },
    action: () => ({ loop: false, frames: [1, 2, 3] }),
    pixels: () => bytes,
  }
  const result = studyStructure(cache, camera, pack, 'plate')
  assert.equal(result.frames[0].outline, 24)
  assert.equal(result.counts.retained, 6)
  assert.equal(result.candidates.length, 0)
  assert.deepEqual(
    result.probe(2, [2, 3]).map((c) => c.color),
    [dark, light],
  )
  bytes[0] = 0
  assert.throws(() => studyStructure(cache, camera, pack, 'plate'), assert.AssertionError)
})

// One pixel across, four sample columns. Both plates have identical tag
// histograms and colors. Only the order of the strips distinguishes them.
function strips({ outside = false, states = ['open', 'lit', 'open'], loop = false, vertical = false } = {}) {
  const n = 10,
    scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10)
  camera.position.z = 5
  camera.updateMatrixWorld()
  function part(tag, width, color, z) {
    const mesh = new T.Mesh(new T.PlaneGeometry(width, 4), new T.MeshBasicMaterial({ color }))
    mesh.name = tag
    mesh.position.z = z
    scene.add(mesh)
    return mesh
  }
  const a = part('a', 0.5, dark, 0),
    c = part('c', 0.25, light, 0),
    b = part('b', 0.25, dark, 1)
  const cover = part(states.includes('alias') ? 'c' : 'd', 0.25, light, 2)
  const positions = [1, 5, 2, 6, 1, 4, 2, 3, 5]
  const cache = captureGeometry(
    {
      scene,
      surfaceRef: (o) => ({ tag: () => o.name }),
      pose(u) {
        const t = Math.round(u * states.length),
          state = states[t],
          x = positions[t]
        const place = (o, p) => {
          o.rotation.z = vertical ? -Math.PI / 2 : 0
          o.position.x = vertical ? 4 : x + p
          o.position.y = vertical ? n - x - p : 6
        }
        place(a, outside ? 0.5 : 0.25)
        place(c, outside ? 0.125 : 0.625)
        place(b, state === 'closed' ? 0.625 : 0.875)
        place(cover, ['cover', 'alias'].includes(state) ? 0.625 : 20)
        const normals = a.geometry.attributes.normal
        for (let i = 0; i < normals.count; i++)
          normals.setXYZ(i, 0, state === 'lit' ? 1 : 0, state === 'lit' ? 0 : 1)
        scene.updateMatrixWorld(true)
      },
    },
    states.length,
  )
  const pass = cacheRaster(cache, null, camera, n, 4),
    base = []
  for (let t = 0; t < states.length; t++) {
    pass.project(t)
    pass.raster(true, ({ grid, automatic }) => {
      const counts = {}
      grid.faces.forEach((face, k) => {
        if (!face) return
        const q = Math.floor(k / (n * 16)) * n + Math.floor((k % (4 * n)) / 4)
        const key = q + ' ' + grid.tags[k]
        counts[key] = (counts[key] ?? 0) + 1
      })
      base.push({ counts, color: automatic.color, cover: automatic.cover })
    })
  }
  const frames = traceSurface(cache, camera, { size: n, loop, space: 'aligned', points: 'bands' })
  return { frames, base, cache, camera }
}

test('same coverage and identical pixels can encode different moving separators', () => {
  const { frames, base } = strips()
  const other = strips({ outside: true })
  assert.deepEqual(base, other.base)
  assert.notEqual(base[0].color[21], base[1].color[25])
  for (const [t, { bands }] of frames.entries()) {
    assert.equal(bands.length, 1)
    const [band] = bands
    assert.equal(band.axis, 'x')
    assert.deepEqual(band.sources, ['a', 'c', 'b'])
    assert.deepEqual(
      other.frames[t].bands.map((v) => v.sources),
      [['c', 'a', 'b']],
    )
    const start = [6, 22, 10][t]
    assert.deepEqual(
      band.spans,
      Array.from({ length: 16 }, (_, i) => [i + 8, start, start + 1]),
    )
    assert.equal(band.samples, 16)
    assert.equal(band.kept, 0)
    assert.equal(band.previous, t ? 1 : null)
    assert.equal(band.next, t === 2 ? null : 1)
  }
})

test('closure, a visible third party and reappearance split tracks, including vertical scans', () => {
  const states = ['open', 'open', 'closed', 'open', 'cover', 'open', 'open']
  const { frames } = strips({ states, vertical: true, loop: true })
  assert.deepEqual(
    frames.map((f) => f.bands.map((b) => [b.axis, b.sources.join(''), b.previous, b.next])),
    [
      [['y', 'acb', 1, 1]],
      [['y', 'acb', 1, null]],
      [],
      [['y', 'acb', null, null]],
      [['y', 'adb', null, null]],
      [['y', 'acb', null, 1]],
      [['y', 'acb', 1, 1]],
    ],
  )
})

test('an identically tagged occluder cannot inherit a track even with the same screen order', () => {
  const { frames } = strips({ states: ['open', 'alias', 'open'] })
  for (const f of frames) {
    const [b] = f.bands
    assert.deepEqual([b.sources, b.previous, b.next], [['a', 'c', 'b'], null, null])
  }
})

test('a blank lane, a fork, a wide middle and a stale background tag cannot bridge separate strips', () => {
  function rows(...lines) {
    const tags = lines
      .map((line) => line.padEnd(8, '.'))
      .join('')
      .padEnd(64, '.')
      .split('')
    const faces = Uint8Array.from(tags, (t) => t !== '.')
    for (let i = 0; i < 64; i++) if (!faces[i]) tags[i] = 'c'
    return findBands({ tags, faces }, 2, 4)
      .filter((b) => b.axis === 'x' && b.sources.join('') === 'acb')
      .map((b) => b.spans)
  }
  assert.deepEqual(rows('acb', 'a.b', 'acb', 'acccccb'), [[[0, 1, 2]], [[2, 1, 2]]])
  assert.deepEqual(rows('accccb', 'acbacb', 'accccb'), [[[0, 1, 5]], [[1, 1, 2]], [[1, 4, 5]], [[2, 1, 5]]])
  assert.deepEqual(rows('acb', '.acb', '..acb'), [
    [
      [0, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
    ],
  ])
  assert.deepEqual(rows('......ac', 'b', 'aca'), [])
})

test('the strip scan refuses inputs without comparable source or projection evidence', () => {
  const { cache, camera } = strips()
  const run = (extra) =>
    traceSurface(cache, camera, { size: 10, loop: false, space: 'aligned', points: 'bands', ...extra })
  for (const opts of [{ space: 'raw' }, { votes: true }, { colorGroups: [] }, { anchor: 'color' }])
    assert.throws(() => run(opts), /aligned/)
  const batch = cache.layouts[0].batches[0]
  batch.sample = () => 0
  assert.throws(() => run({}), /无贴图/)
  delete batch.sample
  delete batch.source
  assert.throws(() => run({}), /来源/)
})
