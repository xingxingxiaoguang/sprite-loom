import { compose } from '../fixtures/track-composition.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { silhouette, integrate, outlineProjector } from '../fixtures/silhouette.js'
import { preservePaths } from '../fixtures/outline-path.js'
import { topology, maskStats } from '../fixtures/outline-metrics.js'
import { projectedSurface, bindStroke, followStroke } from '../fixtures/outline-track.js'
import { auditTracks } from '../fixtures/track-audit.js'
import { compareTracks, schedule } from '../fixtures/track-placement.js'
import { surfaceRules } from '../fixtures/surface-rules.js'
import { extensionTest, preservesShape } from '../fixtures/track-extension.js'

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

// Indexed narrow ribbon with a seam at x=3. The thin moving occluder
// has its own faces, even when the outer silhouette never changes.
function ribbon({
  gap = 0,
  transform = (x, y) => [x, y, 0],
  depth = -1,
  screen = [2.02, 2.04],
  width = 0.18,
} = {}) {
  const points = [],
    faces = []
  function rect(x0, x1, w, project) {
    const k = points.length
    for (const [x, y] of [
      [x0, -w],
      [x1, -w],
      [x1, w],
      [x0, w],
    ])
      points.push(project(x, y))
    faces.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  rect(1, 3 - gap, width, transform)
  rect(3 + gap, 5, width, transform)
  rect(...screen, 0.12, (x, y) => [x, y, typeof depth === 'function' ? depth(x) : depth])
  return projectedSurface(points, faces)
}
const seed = [1.23, 0, 4.71, 0]
test('a continuous binding follows a translating and rotating subpixel ribbon without either raster endpoint', () => {
  const track = bindStroke(ribbon(), seed)
  assert.ok(track.pieces.length >= 4)
  for (const angle of [0, 0.1, 0.5, Math.PI / 2, Math.PI, 2.9]) {
    const transform = (x, y) => [
      1.15 + x * Math.cos(angle) - y * Math.sin(angle),
      3.13 + x * Math.sin(angle) + y * Math.cos(angle),
      x * 0.2,
    ]
    const { points } = followStroke(ribbon({ transform, width: 0.01 }), track)
    for (const [x, p] of [
      [seed[0], points[0]],
      [seed[2], points.at(-1)],
    ]) {
      const expected = transform(x, 0)
      expected.forEach((v, i) => near(p[i], v))
    }
  }
})
test('a real gap invalidates the stroke immediately, including when unrelated geometry fills it', () => {
  const track = bindStroke(ribbon(), seed)
  assert.equal(followStroke(ribbon({ gap: 0.01 }), track).reason, 'split')
  assert.equal(followStroke(ribbon({ gap: 0.01, screen: [2.95, 3.05] }), track).reason, 'split')
  assert.equal(bindStroke(ribbon({ gap: 0.01 }), seed).reason, 'gap')
  assert.equal(bindStroke(ribbon({ gap: 0.01, screen: [2.95, 3.05] }), seed).reason, 'split')
  assert.ok(followStroke(ribbon(), track).points)
})
test('a partial, crossing or complete occluder stops a track on that frame, even inside the silhouette', () => {
  const track = bindStroke(ribbon(), seed)
  for (const opts of [{ depth: 1 }, { depth: (x) => x - 2.039 }, { depth: 1, screen: [1, 5] }]) {
    assert.equal(followStroke(ribbon(opts), track).reason, 'hidden')
  }
  assert.equal(followStroke(ribbon({ width: 0 }), track).reason, 'collapsed')
  assert.ok(followStroke(ribbon({ depth: -0.001 }), track).points)
})

test('a second moving pose can support a real bridge, but a hidden stroke cannot be carried through', () => {
  const n = 7
  function frame(t, seeded, hidden = false) {
    const base = new Uint8Array(n * n),
      areas = new Float64Array(n * n).fill(0.35)
    const cover = new Uint8Array(n * n).fill(1)
    const y = 2.5 + 0.08 * t
    base[15] = 1
    if (seeded) base[18] = 1
    const surface = projectedSurface(
      [
        [1, y - 0.1, 0],
        [5, y - 0.1, 0],
        [5, y + 0.1, 0],
        [1, y + 0.1, 0],
        [2, y - 0.1, 1],
        [2.05, y - 0.1, 1],
        [2, y + 0.1, 1],
      ],
      [0, 1, 2, 0, 2, 3, ...(hidden ? [4, 5, 6] : [])],
    )
    return {
      base,
      areas,
      cover,
      segments: boxes([1, y - 0.1, 5, y + 0.1]),
      bridges: seeded ? [{ line: [1.23, y, 4.71, y] }] : [],
      surface: () => surface,
    }
  }
  const frames = [frame(-1, false), frame(0, true), frame(1, false)]
  const a = compareTracks(frames, n, false)
  assert.equal(a.local[1].joins, 0)
  assert.equal(a.tracked[1].joins, 1)
  const side = a.tracked.findIndex((r) => r.lines.some((l) => l.tip))
  assert.ok(side === 0 || side === 2)
  near(a.tracked[side].lines[0].points[0][1], 2.5 + 0.08 * (side - 1))
  for (const unavailable of ['hidden', 'no color']) {
    const blocked = [frame(-1, false, true), frame(0, true), frame(1, false, unavailable === 'hidden')]
    if (unavailable === 'no color') blocked[2].cover[16] = 0
    assert.equal(compareTracks(blocked, n, false).tracked[1].joins, 0)
  }
})
test('temporal choices include the loop seam, leave existing movement alone and minimize area cost', () => {
  const none = { base: [0, 0], mask: [0, 0], added: [], joins: 0, cost: 0 }
  const a = { ...none, mask: [0, 1], added: [1], joins: 1, cost: 0.1 }
  const b = { ...none, mask: [1, 0], added: [0], joins: 1, cost: 0.2 }
  const choices = [[none, b, a], [none], [none]]
  assert.deepEqual(schedule(choices, false), [a, none, none])
  assert.deepEqual(schedule(choices, true), [none, none, none])
  assert.deepEqual(schedule([[none, b, a], [none], [none, b, a]], true), [none, none, none])
  const moved = { ...none, base: [0, 1], mask: [0, 1] }
  assert.deepEqual(schedule([[none], [moved], [none]], true), [none, moved, none])
})
test('the optimized pair search matches full enumeration with unequal row sizes and real motion', () => {
  const rows = [[0, 1, 2], [2, 3], [0, 1], [0], [0, 1, 2, 3], [1, 3], [0, 1, 2]].map((row) => {
    const base = [row[0] & 1, row[0] >> 1]
    return row.map((code) => {
      const mask = [code & 1, code >> 1]
      const added = [0, 1].filter((q) => mask[q] && !base[q])
      return { base, mask, added, joins: Number(added.length > 0), cost: code }
    })
  })
  const score = (path) => path.reduce((s, r) => s + 100 * r.joins - r.cost, 0)
  const all = rows.reduce((paths, row) => paths.flatMap((p) => row.map((c) => [...p, c])), [[]])
  for (const loop of [false, true]) {
    const allowed = (path) =>
      path.every((b, i) => {
        if (!loop && (i === 0 || i === path.length - 1)) return true
        const a = path[(i + path.length - 1) % path.length],
          c = path[(i + 1) % path.length]
        const turn = (key, q) => a[key][q] === c[key][q] && a[key][q] !== b[key][q]
        return [0, 1].every((q) => !turn('mask', q) || turn('base', q))
      })
    const chosen = schedule(rows, loop)
    assert.ok(allowed(chosen))
    assert.equal(score(chosen), Math.max(...all.filter(allowed).map(score)))
  }
})
test('a stationary screen mask can hide an exact half-unit return along a moving surface', () => {
  const track = bindStroke(ribbon(), [1.5, 0, 2.5, 0])
  const frames = [0, 1, 0].map((dx) => {
    const base = [0, 1, 0, 0, 0, 0]
    const tracked = [0, 1, 1, 1, 0, 0]
    return {
      base,
      bridge: base,
      local: base,
      tracked,
      surface: () => ribbon({ transform: (x, y) => [x + dx, y, 0] }),
    }
  })
  const checks = auditTracks(frames, [{ track }], 6, false)
  assert.equal(checks.triples, 1)
  near(checks.length, 1)
  near(checks.base.turns, 0.5)
  near(checks.tracked.turns, 0)
  frames[1].surface = () => ribbon({ depth: 1, screen: [3, 3.02], transform: (x, y) => [x + 1, y, 0] })
  assert.equal(auditTracks(frames, [{ track }], 6, false).triples, 0)
})

function translatingRows(offsets) {
  const n = 8
  const track = bindStroke(ribbon(), [1.5, 0, 2.5, 0])
  const frames = offsets.map((dx) => ({
    base: new Uint8Array(n * n),
    surface: () => ribbon({ transform: (x, y) => [x + dx, y + 1, 0] }),
  }))
  const choices = frames.map(({ base }) =>
    [[], [9], [10]].map((added) => {
      const mask = base.slice()
      for (const q of added) mask[q] = 1
      return { base, added, mask, joins: added.length, cost: added[0] === 9 ? 0.2 : 0.4 }
    }),
  )
  return { n, frames, choices, tracks: [{ track }] }
}
test('reject an unchanged screen pixel when a visible moving line passes in and out of it', () => {
  const { frames, tracks, n, choices } = translatingRows([0, 1, 0])
  const rules = surfaceRules(frames, tracks, n, false)
  const simple = schedule(choices, false)
  assert.deepEqual(
    simple.map((r) => r.added),
    [[9], [9], [9]],
  )
  const selected = schedule(choices, false, rules)
  assert.ok(selected.some((c) => c.added[0] !== 9))
  const score = (path) =>
    auditTracks(
      frames.map((f, t) => ({ ...f, local: path[t].mask, tracked: simple[t].mask, bridge: f.base })),
      tracks,
      n,
      false,
    )
  const result = score(selected)
  near(result.tracked.newTurns, 0.5)
  near(result.local.newTurns, 0)
  assert.deepEqual(
    rules[1].map((x) => x.cells),
    [
      [9, 10, 9],
      [10, 11, 10],
    ],
  )
  frames[1].surface = () => ribbon({ transform: (x, y) => [x + 1, y, 0], depth: 1, screen: [2.7, 2.71] })
  assert.deepEqual(surfaceRules(frames, tracks, n, false), [[], [], []])
})
test('constrained search agrees with an independent enumeration at both loop seams and under camera offsets', () => {
  const { frames, tracks, n, choices } = translatingRows([1, 0, 0.125, 0, 0])
  choices[2] = choices[2].slice(0, 1)
  const paths = choices.reduce((ps, row) => ps.flatMap((p) => row.map((c) => [...p, c])), [[]])
  const score = (p) => p.reduce((s, r) => s + 100 * r.joins - r.cost, 0)
  for (const loop of [true, false])
    for (const dx of [0, 0.125, -0.125]) {
      const shifted = frames.map((f, i) => ({
        ...f,
        surface: () => ribbon({ transform: (x, y) => [x + [1, 0, 0.125, 0, 0][i] + dx, y + 1, 0] }),
      }))
      const valid = (path) => {
        const sequence = shifted.map((f, i) => ({
          ...f,
          local: path[i].mask,
          bridge: f.base,
          tracked: f.base,
          edits: {},
          areas: f.base,
          shifts: [],
        }))
        return (
          !maskStats(sequence, 'local', n, loop).newFlips &&
          !auditTracks(sequence, tracks, n, loop).local.newTurns
        )
      }
      const rules = surfaceRules(frames, tracks, n, loop, dx, 0)
      const chosen = schedule(choices, loop, rules)
      assert.ok(valid(chosen))
      near(score(chosen), Math.max(...paths.filter(valid).map(score)))
    }
})

test('shortest repair and impossibility agree with exhaustive edge edits, including an unfillable fork', () => {
  const masks = [
    [0, 0],
    [0, 1],
    [0, 0],
    [1, 1],
  ]
  const frames = masks.map((base) => ({
    base,
    areas: base.map((x) => (x ? 0.7 : 0.3)),
    cover: base.map((x) => (x ? 0.75 : 0.25)),
  }))
  const base = masks.flat()
  const rules = [[], [{ cells: [1, 0, 1] }], [{ cells: [0, 1, 0] }], []]
  for (const loop of [false, true]) {
    const solve = extensionTest(frames, rules, loop)
    const legal = (bits) => {
      const on = (i) => base[i] ^ ((bits >> i) & 1)
      return masks.every((_, t) => {
        if (!loop && (t === 0 || t === 3)) return true
        return [[0, 0, 0], [1, 1, 1], ...rules[t].map((r) => r.cells)].every(([a, b, c]) => {
          const x = ((t + 3) % 4) * 2 + a,
            y = t * 2 + b,
            z = ((t + 1) % 4) * 2 + c
          return (base[x] === base[z] && base[x] !== base[y]) || on(x) !== on(z) || on(x) === on(y)
        })
      })
    }
    const all = Array.from({ length: 256 }, (_, i) => i).filter(legal)
    for (const deletions of [false, true])
      for (const q of [0, 1, 2, 4, 5]) {
        const allowed = (i) => deletions || !base[i]
        const result = solve([q], allowed)
        const matches = all
          .filter((bits) => (bits >> q) & 1)
          .filter((bits) => base.every((_, i) => !((bits >> i) & 1) || allowed(i)))
        if (!matches.length) assert.equal(result.status, 'impossible')
        else {
          const changed = [...result.added, ...result.removed]
          assert.ok(matches.includes(changed.reduce((b, i) => b | (1 << i), 0)))
          assert.equal(changed.length, Math.min(...matches.map((x) => x.toString(2).split('1').length - 1)))
        }
      }
    assert.equal(solve([2], (i) => i === 2).status, 'impossible')
    assert.equal(solve([2], () => true, 1).status, 'unknown')
  }
})
test('shape audit distinguishes a moved island and a sealed hole from an ordinary connection', () => {
  function preserves(before, after) {
    const check = (cells) => {
      const labels = new Int32Array(25)
      const mask = Uint8Array.from(labels, (_, q) => +cells.includes(q))
      return { shape: topology(mask, 5, labels), labels }
    }
    const a = check(before),
      b = check(after)
    return preservesShape(a.shape, b.shape, a.labels, b.labels)
  }
  assert.equal(preserves([11, 13], [11, 12, 13]), true)
  assert.equal(preserves([11, 13], [11, 14]), false)
  assert.equal(preserves([11, 12, 13], [11, 13]), false)
  assert.equal(preserves([7, 11, 13], [7, 11, 13, 17]), false)
})

test('two independently valid repairs cannot jointly introduce a three-frame return', () => {
  const base = new Uint8Array(25)
  base[11] = base[13] = 1
  const frames = Array.from({ length: 6 }, () => ({ base }))
  const rows = frames.map((f) => ({ mask: f.base }))
  const rules = frames.map(() => [])
  const offer = (t) => ({ t, cells: [12], support: { status: 'possible', added: [t * 25 + 12] } })
  const choose = (a, b, loop = false) => compose(frames, rows, rules, [offer(a), offer(b)], 5, loop)
  const a = choose(0, 5)
  assert.equal(a.selected.length, 2)
  assert.equal(a.masks[0][12], 1)
  const pair = (t) => ({
    t,
    cells: [12],
    support: { status: 'possible', added: [25 * t + 12, 25 * (t + 1) + 12] },
  })
  const join = (proposals) => compose(frames, rows, rules, proposals, 5, true).selected.length
  assert.equal(join([pair(0)]), 1)
  assert.equal(join([pair(3)]), 1)
  assert.equal(join([pair(0), pair(3)]), 1)
  assert.equal(choose(0, 5, true).selected.length, 0)
  assert.equal(base[12], 0)
})
