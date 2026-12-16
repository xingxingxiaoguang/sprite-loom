import test from 'node:test'
import assert from 'node:assert/strict'
import { silhouette, integrate, outlineProjector } from '../fixtures/silhouette.js'
import { preservePaths } from '../fixtures/outline-path.js'
import { topology, maskStats } from '../fixtures/outline-metrics.js'
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)
function boxes(...rects) {
  const points = [],
    tri = []
  for (const [x, y, r, b] of rects) {
    const k = points.length
    points.push([x, y], [x, b], [r, b], [r, y])
    tri.push(k, k + 1, k + 2, k + 3, k + 2, k)
  }
  return silhouette(points, tri)
}
test('a strip between all sample centers retains its area under translation', () => {
  const s = boxes([1, 0.15, 4, 0.17])
  for (const dx of [0, 0.125, 0.5, -0.25]) {
    const { areas, total } = integrate(s, 6, dx, dx + 1)
    near(total, 0.06)
    near(
      areas.reduce((a, b) => a + b),
      total,
    )
  }
  near(integrate(s, 6).areas[2], 0.02)
})
test('coplanar overlap, duplicated edges and T junctions contribute only once', () => {
  const a = [0.25, 0.5, 2.5, 3],
    b = [1, 0.5, 3.5, 2],
    c = [2.5, 2, 3.5, 3]
  const square = integrate(boxes([0.25, 0.5, 3.5, 3]), 4)
  for (const rects of [
    [a, b, c, b],
    [b, a, b, c],
    [c, b, a],
  ]) {
    const { areas, total } = integrate(boxes(...rects), 4)
    near(total, 3.25 * 2.5)
    areas.forEach((v, i) => near(v, square.areas[i]))
  }
})
test('hole, island inside it and frame clipping have distinct signed boundaries', () => {
  const s = boxes([-1, 0, 6, 1], [-1, 1, 1, 4], [4, 1, 6, 4], [-1, 4, 6, 5], [2.1, 2.1, 2.9, 2.9])
  const { areas, total } = integrate(s, 5)
  near(total, 35 - 9 + 0.64)
  near(
    areas.reduce((a, b) => a + b),
    16 + 0.64,
  )
  near(areas[12], 0.64)
  near(areas[7], 0)
})
test('diagonal coverage, exact half, collapsed faces and internal fan edges', () => {
  const points = [
    [0, 0],
    [3, 0],
    [0, 3],
    [1, 1],
  ]
  for (const tri of [
    [0, 1, 2],
    [0, 3, 1, 3, 1, 2, 2, 3, 0, 0, 0, 1],
  ]) {
    const { areas, total } = integrate(silhouette(points, tri), 3)
    near(total, 4.5)
    ;[1, 1, 0.5, 1, 0.5, 0, 0.5, 0, 0].forEach((x, i) => near(areas[i], x))
  }
})
test('intersecting diagonals remove just the covered sections', () => {
  const points = [
    [0, 0],
    [2, 0],
    [0, 2],
    [0, 0],
    [2, 0],
    [2, 2],
  ]
  const { areas, total } = integrate(silhouette(points, [0, 1, 2, 3, 4, 5]), 2)
  near(total, 3)
  ;[1, 1, 0.5, 0.5].forEach((x, i) => near(areas[i], x))
})

test('projection respects drawn batches, global indices and motion offsets', () => {
  const project = outlineProjector({
    count: 6,
    topology: [0, 1, 2, 0, 1, 2, 3, 4, 5],
    layouts: [
      { faceStart: 0, batches: [] },
      { faceStart: 1, batches: [{ start: 3, count: 3 }] },
    ],
  })
  const data = [0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]
  const delta = [0, 0, 0, 0, 0, 0, 1, 2, 1, 2, 1, 2]
  const { areas, total } = integrate(project({ data, delta }), 4)
  near(total, 0.5)
  near(areas[9], 0.5)
})
test('a new return across a loop seam is distinct from an existing return and a single shot', () => {
  const frames = [1, 0, 0].map((v) => ({ base: [0], bridge: [v], areas: [0.4], edits: {}, shifts: [] }))
  const examples = frames.map(() => ({ turns: [], singles: [] }))
  assert.equal(maskStats(frames, 'bridge', 1, false).flips, 0)
  assert.equal(maskStats(frames, 'bridge', 1, true, examples).newFlips, 1)
  assert.deepEqual(examples[0].singles, [0])
  assert.deepEqual(
    examples[0].turns[0].samples.map((s) => s.fill),
    [0, 1, 0],
  )
  frames[0].base[0] = 1
  assert.equal(maskStats(frames, 'bridge', 1, true).newFlips, 0)
})
function connect(segments, zero = -1) {
  const n = 7,
    { areas } = integrate(segments, n)
  const occupied = Uint8Array.from(areas, (a) => +(a >= 0.5))
  const votes = Uint8Array.from(areas, (a, i) => +(a > 0 && i !== zero))
  return preservePaths(occupied, areas, votes, segments, n)
}
const ends = [
  [1, 3, 2, 4],
  [5, 3, 6, 4],
]
test('restore a continuous thin neck only with real color support in all three cells', () => {
  const s = boxes(...ends, [2, 3.35, 5, 3.65])
  const { mask, links } = connect(s)
  assert.deepEqual(
    links.map((l) => l.cells),
    [[23, 24, 25]],
  )
  assert.deepEqual(topology(mask, 7), { parts: 1, holes: 0, dots: 0 })
  assert.equal(connect(s, 24).links.length, 0)
})
test('a subpixel air gap or third island vetoes an otherwise plausible path', () => {
  const gap = boxes(...ends, [2, 3.35, 3.49, 3.65], [3.51, 3.35, 5, 3.65])
  assert.equal(connect(gap).links.length, 0)
  const third = boxes(...ends, [2, 3.35, 5, 3.65], [3, 2, 4, 3])
  assert.equal(connect(third).links.length, 0)
})
test('do not seal a background opening when joining islands', () => {
  const s = boxes(...ends, [2, 3.35, 5, 3.65], [1, 4, 2, 6], [2, 5, 4, 6], [3, 4, 4, 5])
  const { mask, links } = connect(s)
  assert.equal(links.length, 0)
  assert.equal(topology(mask, 7).holes, 0)
})
