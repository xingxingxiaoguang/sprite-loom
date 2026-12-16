import test from 'node:test'
import assert from 'node:assert/strict'
import { triangle, total, visible } from '../fixtures/visible-polygons.js'
import { drawPair } from '../fixtures/eye-pairs.js'
import { inkSource, inkRun, readEdges, edgeBounds } from '../fixtures/surface-ink.js'

const dark = 0xff101010,
  ink = 0xff343434,
  skin = 0xffcccccc
const n = 5
function pose() {
  return {
    visible: [1, 1],
    area: [0.2, 0.3],
    samples: [0, 4],
    representative: [0, 1],
    shared: {
      cells: [11, 13],
      edits: [
        [7, skin],
        [11, ink],
        [13, ink],
      ],
    },
    pixels: new Uint32Array(25).fill(skin),
  }
}

test('same contact can have equal, positive or reversed lightness without moving the eye', () => {
  const row = pose()
  const edge = (brow) => {
    row.pixels[6] = brow
    return readEdges(row.pixels, row.shared, n, [6]).filter((e) => e.brow)
  }
  assert.equal(edge(ink).length, 1)
  assert.equal(edge(ink)[0].light, 0)
  assert.ok(edge(skin)[0].light > 0.1)
  assert.ok(edge(dark)[0].light < 0)
  assert.equal(readEdges(row.pixels, row.shared, n, [9]).filter((e) => e.brow).length, 0)
})

test('an unsampled sliver has positive area, a front surface still occludes it', () => {
  const shape = [
    [0, 0, 1],
    [0.001, 0, 1],
    [0, 1, 1],
  ]
  const eye = triangle(shape, 'ink', 1)
  const block = triangle(
    [
      [0, 0, 2],
      [1, 0, 2],
      [0, 2, 2],
    ],
    'hair',
    0,
  )
  assert.equal(total(visible([eye], 'ink')), 0.0005)
  assert.equal(total(visible([eye, block], 'ink')), 0)
})

test('proof for the full interval is separate from the existing drawing permission', () => {
  const rows = [pose(), pose(), pose()]
  const before = structuredClone(rows)
  const run = inkRun(rows, [dark, dark])
  assert.deepEqual(run.support, { representative: false, samples: false, area: true })
  assert.deepEqual(run.draws[0].edits, [
    [7, skin],
    [11, dark],
    [13, dark],
  ])
  assert.deepEqual(rows, before)
  for (const missing of [
    { area: [0, 1] },
    { area: [1e-12, 1] },
    { area: [NaN, 1] },
    { shared: undefined },
    { visible: [1, 0] },
  ]) {
    const blocked = inkRun([pose(), { ...pose(), ...missing }, pose()], [dark, dark])
    assert.deepEqual(blocked.draws, [])
  }
})

test('retained silhouette stays unchanged even when the style differs', () => {
  const row = pose()
  row.fixed = [11, undefined]
  row.pixels[11] = ink
  row.shared.edits.splice(1, 1)
  const draw = inkRun([row], [dark, dark]).draws[0]
  assert.deepEqual(draw.cells, [11, 13])
  assert.deepEqual(draw.edits, [
    [7, skin],
    [13, dark],
  ])
})

test('one geometry owner can lose the second ink without hiding it', () => {
  const data = Float64Array.from([
    0, 0, 1, 0, 0.5, 0, 1, 0, 0, 0.5, 1, 0, 1, 0, 1, 0, 1.5, 0, 1, 0, 1, 0.5, 1, 0, 0, 0, 2, 0, 0.5, 0, 2, 0,
    0, 0.5, 2, 0,
  ])
  const batch = {
    start: 0,
    count: 9,
    source: { tag: (i) => ['left', 'right', 'foreground'][i / 3] },
    ramp: [ink],
  }
  const source = inkSource(
    {
      layouts: [{ faceStart: 0, batches: [batch] }],
      topology: Uint32Array.from({ length: 9 }, (_, i) => i),
    },
    ['left', 'right'],
    2,
  )
  const observe = () =>
    source.measure({
      data,
      delta: null,
      grid: { faces: [3, 2, 2] },
      automatic: { face: [3] },
    })
  const before = observe()
  assert.deepEqual(before.representative, [0, 0])
  assert.deepEqual(before.samples, [0, 2])
  assert.deepEqual(before.area, [0, 0.125])
  for (const i of [6, 7, 8]) data[i * 4 + 2] = 0
  assert.deepEqual(observe().area, [0.125, 0.125])
})

test('minimum weak-edge count is evaluated without changing the selected path', () => {
  const pixels = new Uint32Array(36).fill(skin)
  pixels[7] = ink
  const row = {
    anchors: [
      { x: 1.5, y: 2.9 },
      { x: 3.5, y: 2.9 },
    ],
    choices: [1, 3].map((x) => [2, 3].map((y) => ({ x, y, cost: 0, local: true }))),
    previous: new Map([13, 15, 19, 21].map((q) => [q, skin])),
    colors: [ink, ink],
    removed: [],
  }
  const pair = row.choices.map((options) => options[0])
  const frame = { pixels, interval: [1, 1] }
  for (const [key, color] of [
    ['shared', ink],
    ['ink', dark],
  ]) {
    const mark = drawPair({ ...row, colors: [color, color] }, pair, 6)
    frame[key] = { ...mark, via: 'each', edges: readEdges(pixels, mark, 6, []) }
  }
  const snapshot = structuredClone(frame)
  const bounds = edgeBounds([row], [frame], [dark, dark], 6)
  assert.deepEqual(bounds.shared, { actual: 1, minimum: 0, blocked: [] })
  assert.deepEqual(frame, snapshot)
})
