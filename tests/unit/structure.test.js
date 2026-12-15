import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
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
