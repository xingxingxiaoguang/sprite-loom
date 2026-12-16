import { pairOptions, comparePairs, gapEvidence } from '../fixtures/eye-elastic.js'
import {
  stepTrace,
  centerEvidence,
  motionEvidence,
  followEyes,
  solveEyes,
  eyePlate,
  composeEyes,
  phaseConflict,
} from '../fixtures/eye-pairs.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fixedPhase } from '../fixtures/stroke-phase.js'
import { distanceChange, modelStrokes, placeStrokes, visibleRuns } from '../fixtures/model-strokes.js'

test('model distance is invariant to rigid motion but not local deformation', () => {
  const a = [0, 0, 0, 2, 0, 0, 0, 1, 0]
  const b = [1, 2, 3, 1, 4, 3, 0, 2, 3]
  assert.equal(distanceChange([a, b], [0, 1, 2]), 0)
  b[6] = -1
  assert.equal(distanceChange([a, b], [0, 1, 2]), 1)
})

test('a stroke can move to supported skin, never across a blocked separating row', () => {
  const points = [
    { x: 3, y: 1.5 },
    { x: 3.5, y: 3.5 },
  ]
  const permit = (q, i) => [8, 9, 14, 15, 21].includes(q) && i !== 1
  assert.equal(placeStrokes(6, points, permit, true), undefined)
  const mark = placeStrokes(6, points, permit, false)
  assert.deepEqual(mark.cells, [8, 9, 21])
  assert.deepEqual(mark.moved, [21])
  assert.equal(
    placeStrokes(6, points, (q, i) => q !== 14 && permit(q, i), false),
    undefined,
  )
  assert.equal(placeStrokes(6, points.toReversed(), permit, false), undefined)
})

test('rebuilding the substrate preserves the model and cancels on hidden or deforming ink', () => {
  const n = 8,
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10),
    scene = new T.Scene()
  camera.position.z = 5
  camera.updateMatrixWorld()
  function add(tag, w, h, x, y, z, color) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color }))
    m.position.set(x, n - y, z)
    m.name = tag
    scene.add(m)
    return m
  }
  add('base', 8, 8, 4, 4, 0, 0xcca677)
  add('a', 1, 0.5, 4, 3, 1, 0x222222)
  const lower = add('b', 0.5, 0.5, 4.25, 3.75, 1, 0x333333)
  const cover = add('other', 3, 3, 4, 4, 2, 0x555555)
  function probe(deform) {
    const c = captureGeometry(
      {
        scene,
        pose: (u) => {
          cover.position.x = u === 0 || deform ? 20 : 4
          lower.position.x = u && deform ? 5 : 4.25
          scene.updateMatrixWorld(true)
        },
        surfaceRef: (o) => ({ tag: () => o.name }),
      },
      2,
    )
    const pass = cacheRaster(c, null, camera, n, 4)
    const original = c.layouts.map((l) => l.index.slice())
    const paint = modelStrokes(c, null, camera, n, ['a', 'b', 'base'], true)
    const rows = []
    for (let t = 0; t < 2; t++) {
      pass.project(t)
      pass.raster(true, (obs) => {
        const before = obs.automatic.color.slice()
        rows.push(paint(t, obs))
        assert.deepEqual(obs.automatic.color, before)
      })
    }
    assert.deepEqual(
      c.layouts.map((l) => l.index),
      original,
    )
    return rows
  }
  const [first, second] = probe(false)
  assert.ok(first.free.edits.length)
  assert.ok(first.free.moved.length)
  assert.equal(second.reason, 'hidden')
  assert.deepEqual(
    probe(true).map((r) => r.reason),
    ['deformed', 'deformed'],
  )
})

test('a compact pair fits a single column and still needs a full gap and signed order', () => {
  const anchors = [
    { x: 2.5, y: 1.5 },
    { x: 2.5, y: 3.5 },
  ]
  const allowed = (q) => [6, 10, 14].includes(q)
  assert.equal(placeStrokes(4, anchors, allowed, false), undefined)
  const compact = placeStrokes(4, anchors, allowed, false, 1)
  assert.deepEqual(compact.cells, [6, 14])
  assert.equal(compact.cost, 0)
  assert.equal(
    placeStrokes(4, anchors, (q) => q !== 10 && allowed(q), false, 1),
    undefined,
  )
  assert.equal(placeStrokes(4, anchors.toReversed(), allowed, false, 1), undefined)
})

test('only lack of visibility splits a one-shot action, never a failed placement', () => {
  const yes = { visible: [1, 2], free: {} }
  const blocked = { visible: [2, 2], reason: 'foreign' }
  const hidden = { visible: [0, 4], reason: 'hidden' }
  assert.deepEqual(visibleRuns([yes, blocked, yes, hidden, hidden, yes]), [
    { start: 0, end: 3, complete: false },
    { start: 5, end: 6, complete: true },
  ])
  assert.deepEqual(visibleRuns([hidden, hidden]), [])
})

test('one rounding phase follows the current pose through a one-frame obstruction', () => {
  const choice = (x, y) => ({ x, y, cost: y === 2 ? 1 : 0 })
  const frames = [0, 1, 2].map((i) => ({
    x: 1.5 + 2 * i,
    y: 3.1 + 0.03 * i,
    choices: (i === 1 ? [2] : [3, 2]).map((y) => choice(1 + 2 * i, y)),
  }))
  const result = fixedPhase(frames)
  assert.deepEqual(
    result.path.map((c) => [c.x, c.y]),
    [
      [1, 2],
      [3, 2],
      [5, 2],
    ],
  )
  assert.ok(result.margin > 0)
  frames[1].choices = []
  assert.equal(fixedPhase(frames), undefined)
})

test('a complete set of per-frame choices may have no common phase', () => {
  const pose = (x) => ({ x: 2, y: 4.5, choices: [{ x, y: 4, cost: 0 }] })
  assert.equal(fixedPhase([pose(1), pose(2)]), undefined)
  assert.equal(fixedPhase([]), undefined)
  const row = pose(1)
  row.choices.push({ x: 2, y: 4, cost: 1 })
  assert.deepEqual(fixedPhase([row]).offset, [-0.25, 0])
})

test('a new vote next to the ink cannot overwrite the original foreground', () => {
  const n = 8,
    scene = new T.Scene(),
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10)
  camera.position.z = 5
  camera.updateMatrixWorld()
  function add(tag, x, y, z, w, h, color) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color }))
    m.name = tag
    m.position.set(x, n - y, z)
    scene.add(m)
  }
  add('base', 4, 4, 0, 8, 8, 0xcca677)
  add('upper', 4.5, 3.25, 1, 2, 0.5, 0x222222)
  add('lower', 4.5, 4, 1, 0.5, 0.5, 0x333333)
  // Right half of (5,3). Without the upper stroke the base ties and wins.
  add('front', 5.75, 3.5, 2, 0.5, 1, 0x555555)
  const cache = captureGeometry(
    {
      scene,
      pose: () => scene.updateMatrixWorld(true),
      surfaceRef: (o) => ({ tag: () => o.name }),
    },
    2,
  )
  const pass = cacheRaster(cache, null, camera, n, 4)
  const probe = (scoped) =>
    modelStrokes(cache, null, camera, n, ['upper', 'lower', 'base'], true, { width: 1, scoped })
  const all = probe(false),
    local = probe(true)
  pass.project(0)
  pass.raster(true, (obs) => {
    assert.equal(all(0, obs).reason, 'foreign')
    const row = local(0, obs)
    assert.ok(row.free.edits.length)
    assert.ok(row.options.every((p) => p.edits.every(([q]) => q !== 3 * n + 5)))
  })
})

test('placing an integer eye vector preserves tilt and avoids independent rounding errors', () => {
  const point = (x, y) => ({ x, y, cost: 0 })
  const one = (a, b, left, right) => ({ anchors: [a, b], choices: [left, right], visible: [1, 1] })
  const misaligned = one({ x: 2.5, y: 2.9 }, { x: 6.5, y: 3.1 }, [point(2, 2), point(2, 3)], [point(6, 3)])
  const tilt = one({ x: 2.5, y: 3.5 }, { x: 6.5, y: 2.5 }, [point(2, 3)], [point(6, 2)])
  assert.deepEqual(solveEyes([misaligned], true), [[point(2, 3), point(6, 3)]])
  assert.deepEqual(solveEyes([tilt], true), [[point(2, 3), point(6, 2)]])
  const crowded = one({ x: 2.5, y: 2.5 }, { x: 3.5, y: 2.5 }, [point(2, 2)], [point(3, 2)])
  assert.equal(solveEyes([crowded], true), undefined)
  const blocked = { ...misaligned, choices: [[point(2, 2)], [point(6, 3)]] }
  assert.equal(solveEyes([misaligned, blocked], true), undefined)
  assert.ok(solveEyes([misaligned, blocked], false))
})

test('paired model marks follow a turning head, stop at occlusion and leave a blink to the source', () => {
  const n = 14,
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10)
  camera.position.z = 6
  camera.updateMatrixWorld()
  const scene = new T.Scene(),
    head = new T.Group()
  head.position.set(7, 7, 0)
  scene.add(head)
  function add(parent, name, x, y, z, w, h, color) {
    const part = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color }))
    part.position.set(x, y, z)
    part.name = name
    parent.add(part)
    return part
  }
  add(head, 'face', 0, 0, 0, 11, 10, 0xcc9966)
  add(head, 'b0', -2, 1.6, 1, 1.6, 0.5, 0x553333)
  add(head, 'b1', 2, 1.6, 1, 1.6, 0.5, 0x553333)
  add(head, 'e0', -2, 0, 1, 0.8, 1, 0x332222)
  const eye = add(head, 'e1', 2, 0, 1, 0.8, 1, 0x332222)
  const mask = add(scene, 'hair', 18, 7, 2, 2, 3, 0x991100)
  function run(blink) {
    const cache = captureGeometry(
      {
        scene,
        pose: (u) => {
          const t = Math.round(u * 3)
          head.rotation.z = t === 1 ? 0 : t === 0 ? 0.4 : -0.4
          mask.position.x = !blink && t === 1 ? 9 : 18
          eye.scale.y = blink && t === 1 ? 0.1 : 1
          scene.updateMatrixWorld(true)
        },
        surfaceRef: (o) => ({ tag: () => o.name }),
      },
      3,
    )
    const pass = cacheRaster(cache, null, camera, n, 4)
    const inspect = eyePlate(cache, null, camera, n, ['e0', 'e1', 'b0', 'b1', 'face'])
    const samples = []
    for (let i = 0; i < 3; i++) {
      pass.project(i)
      pass.raster(true, (obs) => {
        const sample = inspect(i, obs)
        samples.push(sample)
        if (blink || i !== 0) return
        // A visibility pass encodes presence only. Its other tags must never
        // change the clean plate, the primary anchors or the legal choices.
        const { faces, tags } = obs.grid
        const eyes = tags.map((tag) => (tag === 'e0' || tag === 'e1' ? tag : null))
        assert.deepEqual(inspect(i, obs, { faces, tags: eyes }), sample)
        const hidden = inspect(i, obs, { faces, tags: eyes.map((tag) => (tag === 'e0' ? null : tag)) })
        assert.equal(hidden.reason, 'hidden')
        assert.equal(hidden.visible[0], 0)
        assert.deepEqual(hidden.anchors, sample.anchors)
      })
    }
    return composeEyes(samples, n)
  }
  const [before, hidden, after] = run(false)
  assert.ok(before.joint.cells[0] > before.joint.cells[1])
  assert.equal(hidden.reason, 'hidden')
  assert.ok(!hidden.joint && !hidden.separate)
  assert.ok(after.joint.cells[0] < after.joint.cells[1])
  const blink = run(true)
  assert.ok(blink.every((r) => !r.joint && !r.separate))
  assert.equal(blink[0].reason, 'deformed')
})

// The right eye normally supplies the last opaque pixel on the cheek.
function outlineScene({
  split,
  wide = false,
  covered = false,
  brow = false,
  lost = false,
  shifted = false,
  eyesOnly = false,
} = {}) {
  const n = 10,
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10)
  camera.position.z = 6
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  function add(tag, x, y, z, width, height, color) {
    const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ color }))
    mesh.name = tag
    if (tag === 'e1') {
      const normals = mesh.geometry.attributes.normal
      for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0)
    }
    mesh.position.set(x, n - y, z)
    scene.add(mesh)
  }
  add('face', split ? 3.5 : 3.625, 5, 0, split ? 5 : 5.25, 8, 0xeecc88)
  add('e0', 3.5, 4.5, 1, 1, 1, 0x332211)
  add('e1', wide ? 7 : split ? 6.625 : 6.5, 4.5, 1, wide ? 2 : split ? 0.75 : 1, 1, 0x332211)
  add('b0', 3.5, 3.5, 1, 1, 1, 0x553322)
  add('b1', brow ? 6.5 : 5.5, 3.5, 1, 1, 1, 0x553322)
  if (covered) add('hand', 6.5, 4.5, 2, 1, 1, 0xaa7744)
  const cache = captureGeometry(
    {
      scene,
      pose: () => scene.updateMatrixWorld(true),
      surfaceRef: (o) => ({ tag: (i) => (split && o.name === 'e1' && i === 3 ? split : o.name) }),
    },
    1,
  )
  const tags = ['e0', 'e1', 'b0', 'b1', 'face']
  const old = eyePlate(cache, null, camera, n, tags)
  const probe = eyePlate(cache, null, camera, n, eyesOnly ? ['e0', 'e1', 'face'] : tags, {
    keepOutline: true,
  })
  const pass = cacheRaster(cache, null, camera, n, 4)
  let result
  pass.project(0)
  pass.raster(true, (obs) => {
    const original = structuredClone(obs.automatic)
    const visibility =
      lost || shifted
        ? { ...obs.grid, tags: obs.grid.tags.map((tag) => (tag === 'e1' ? 'face' : tag)) }
        : obs.grid
    if (shifted) visibility.tags[16 * 40 + 20] = 'e1'
    const row = probe(0, obs, visibility)
    if (!row.reason) assert.notEqual(row.colors[1], original.color[46])
    result = { baseline: old(0, obs).reason, row, mark: composeEyes([row], n)[0].joint }
    assert.deepEqual(obs.automatic, original)
  })
  return result
}

test('an existing outer eye stays at its exact position and keeps its original shade', () => {
  const { baseline, row, mark } = outlineScene()
  assert.equal(baseline, 'silhouette')
  assert.deepEqual(mark.cells, [43, 46])
  assert.deepEqual(
    row.outline.map((c) => [c.q, c.winners, c.before, c.after]),
    [[46, ['e1'], 16, 4]],
  )
  assert.ok(mark.edits.length)
  assert.ok(mark.edits.every(([q]) => q !== 46))
  assert.equal(row.choices[1].length, 1)
})

test('retained ink cannot stand in for another source, an occluded eye or a second contour cell', () => {
  for (const options of [
    { split: 'hair' },
    { split: 'b1' },
    { wide: true },
    { brow: true },
    { covered: true },
    { lost: true },
    { shifted: true },
  ]) {
    const { row, mark } = outlineScene(options)
    assert.equal(mark, undefined, JSON.stringify(options))
    assert.equal(
      row.reason,
      options.covered || options.lost ? 'hidden' : 'silhouette',
      JSON.stringify(options),
    )
    if (options.split) assert.deepEqual(row.outline[0].winners.sort(), ['e1', options.split].sort())
  }
})

test('restricting the edit scope preserves brow pixels without using them as eyes', () => {
  const { row, mark } = outlineScene({ brow: true, eyesOnly: true })
  assert.deepEqual(mark.cells, [43, 46])
  assert.deepEqual(
    row.removed.map(([q]) => q),
    [43],
  )
  assert.ok(row.choices.flat().every((p) => ![33, 36].includes(p.y * 10 + p.x)))
  assert.ok(mark.edits.every(([q]) => q !== 33 && q !== 36))
  for (const extra of [{ split: 'b1' }, { covered: true }])
    assert.equal(outlineScene({ ...extra, eyesOnly: true }).mark, undefined)
})

test('an incompatible pair of poses can rule out a shared offset without any blocked pose', () => {
  const pose = (x) => ({
    anchors: [
      { x: 2, y: 2.5 },
      { x: 5, y: 2.5 },
    ],
    choices: [[{ x, y: 2, cost: 0 }], [{ x: x + 3, y: 2, cost: 0 }]],
  })
  assert.deepEqual(phaseConflict([pose(1), pose(2), pose(1)]), [
    {
      i: 0,
      boxes: [
        [
          [-0.5, 0],
          [-0.5, 0.5],
        ],
      ],
    },
    {
      i: 1,
      boxes: [
        [
          [0, 0.5],
          [-0.5, 0.5],
        ],
      ],
    },
  ])
  assert.equal(phaseConflict([pose(2), pose(2)]), undefined)
  assert.equal(phaseConflict([pose(0), pose(2)]), undefined)
})

test('motion can follow a changing rounding offset but cannot borrow a hidden or unreachable pose', () => {
  const pose = (x, allowed) => ({
    anchors: [
      { x, y: 2.5 },
      { x: x + 3, y: 2.5 },
    ],
    choices: [0, 3].map((dx) => allowed.map((p) => ({ x: p + dx, y: 2, cost: (p + 0.5 - x) ** 2 }))),
  })
  const slow = [pose(2.1, [1]), pose(2.2, [1, 2]), pose(2.3, [2])]
  const turn = [pose(2.2, [1]), pose(2.6, [1]), pose(2.1, [2])]
  assert.deepEqual(
    followEyes(slow).map(([a]) => a.x),
    [1, 2, 2],
  )
  assert.equal(followEyes(turn), undefined)
  for (const rows of [
    [pose(2.2, [1]), pose(2.2, [2])],
    [pose(2.2, [2]), pose(2.3, [1])],
    [pose(2.2, [1]), pose(2.3, [3])],
    [pose(2.2, [1]), {}, pose(2.3, [2])],
    [pose(2.2, [0])],
  ])
    assert.equal(followEyes(rows), undefined)
  const loop = [pose(2.2, [1]), pose(2.8, [2]), pose(2.1, [2])]
  assert.equal(solveEyes(loop, true), undefined)
  assert.deepEqual(motionEvidence(loop).matching, [])
  assert.equal(motionEvidence(loop).chosen.travel, 2)
  assert.deepEqual(motionEvidence([pose(2.2, [2]), pose(2.3, [1])]), { blocked: [0, 1] })
  const evidence = motionEvidence([...loop, pose(1.9, [1])])
  assert.deepEqual(evidence.matching[0].cells, [
    [1, 2],
    [4, 2],
  ])
  assert.equal(evidence.matching[0].travel, 4)
  assert.deepEqual(
    followEyes(loop).map(([a]) => a.x),
    [1, 2, 2],
  )
})

// Both coordinates on either side of the y=3 boundary can round to row 2 or 3.
function liftingPose(y, allowed = [2, 3]) {
  return {
    anchors: [
      { x: 2.5, y },
      { x: 5.5, y },
    ],
    choices: [2, 5].map((x) => allowed.map((row) => ({ x, y: row, cost: (row + 0.5 - y) ** 2 }))),
  }
}
const trajectory = (run, positionFirst) => followEyes(run, { positionFirst })?.map(([a]) => a.y)

test('ranking by projection error retains both legs of a head lift, without pinning the endpoints', () => {
  const lift = [liftingPose(3.45), liftingPose(2.55, [2]), liftingPose(3.45)]
  assert.deepEqual(trajectory(lift, false), [2, 2, 2])
  assert.deepEqual(trajectory(lift, true), [3, 2, 3])
  assert.deepEqual(trajectory(lift.slice(0, 2), true), [3, 2])
  assert.equal(trajectory([lift[0], {}, lift[2]], true), undefined)
  assert.deepEqual(trajectory([liftingPose(3.45, [3]), liftingPose(3)], true), [3, 3])
})

test('position first alone amplifies subpixel reversals even when each step follows the model', () => {
  const run = [liftingPose(3.001), liftingPose(2.999), liftingPose(3.001)]
  assert.deepEqual(trajectory(run, false), [3, 3, 3])
  assert.deepEqual(trajectory(run, true), [3, 2, 3])
})

test('spacing can change by a cell while the eye midpoint still follows the model', () => {
  const pose = (x, spacing, p, q) => ({
    anchors: [
      { x, y: 1.5 },
      { x: x + spacing, y: 1.5 },
    ],
    choices: [[p], [q]].map((c) => c.map((x) => ({ x, y: 1, cost: 0 }))),
  })
  const rows = [pose(1.05, 2.3, 0, 2), pose(2.5, 2.61, 2, 5)]
  assert.ok(rows.every((row) => solveEyes([row], true)))
  assert.equal(followEyes(rows), undefined)
  const center = { positionFirst: true, center: true }
  assert.deepEqual(
    followEyes(rows, center).map((pair) => pair.map((p) => p.x)),
    [
      [0, 2],
      [2, 5],
    ],
  )
  assert.equal(followEyes([rows[0], {}, rows[1]], center), undefined)
  assert.equal(followEyes([pose(1.1, 2, 1, 3), pose(1.2, 2, 0, 2)], center), undefined)
  assert.equal(followEyes([pose(1.1, 2, 0, 2), pose(1.9, 2, 2, 4)], center), undefined)
  assert.deepEqual(centerEvidence(rows), [{ viable: [0] }, { viable: [0], incoming: 1, withinEach: 0 }])
  const trace = stepTrace(rows)
  assert.deepEqual(
    trace.map((r) => r.each),
    [[0], []],
  )
  assert.deepEqual(
    trace.map((r) => r.center),
    [[0], [0]],
  )
  assert.deepEqual(trace[1].pairs, [[2, 1, 5, 1]])
  const reverse = stepTrace([pose(1.1, 2, 1, 3), pose(1.2, 2, 0, 2)])
  assert.deepEqual(reverse[1].center, [])
  const stop = stepTrace([pose(1.1, 2, 0, 2), pose(1.1, 2, 1, 3)])
  assert.deepEqual(stop[1].center, [])
})

test('forward-reachable eye pairs can be excluded by later locked poses', () => {
  const run = [liftingPose(3.1, [2, 3]), liftingPose(3.2, [2])]
  assert.deepEqual(stepTrace(run)[0].center, [0, 1])
  assert.deepEqual(centerEvidence(run), [{ viable: [0] }, { viable: [0], incoming: 1, withinEach: 1 }])
  assert.deepEqual(
    centerEvidence([liftingPose(3.1, [3]), liftingPose(3.2, [2])]).map((r) => r.viable),
    [[], []],
  )
})

test('integer separation, half-cell ties and reflected tilt have distinct rounding envelopes', () => {
  const count = (dx, dy, x, y) =>
    pairOptions({
      anchors: [
        { x: 2.5, y: 2.5 },
        { x: 2.5 + dx, y: 2.5 + dy },
      ],
      choices: [[{ x: 2, y: 2, cost: 0 }], [{ x: 2 + x, y: 2 + y, cost: 0 }]],
    }).audit
  for (const sign of [-1, 1]) {
    assert.equal(count(3, sign * 0.49, 3, sign).tilt, 1)
    assert.equal(count(3, sign * 0.49, 3, sign).exact, 0)
    assert.equal(count(3, sign * 0.5, 3, sign).exact, 1)
    assert.equal(count(3, sign * 0.51, 3, 0).tilt, 1)
    assert.equal(count(3, sign * 0.51, 3, -sign).both, 0)
    assert.equal(count(3, sign, 3, 0).both, 0)
    assert.equal(count(3 + sign * 0.01, 0, 3 + sign, 0).width, 1)
    assert.equal(count(3, 0, 3 + sign, 0).both, 0)
  }
  const gap = count(1.2, 0.8, 1, 1)
  assert.equal(gap.noGap, 1)
  assert.equal(gap.both, 0)
  const joint = count(2.6, -0.7, 2, 0)
  assert.deepEqual([joint.width, joint.tilt, joint.both], [0, 0, 1])
})

test('elastic pairs respect locked contour ink, missing permission and actual gaps in visibility', () => {
  const { row } = outlineScene()
  const forced = {
    ...row,
    anchors: row.anchors.map((p, i) => ({ ...p, x: i ? row.anchors[0].x + 2.4 : p.x })),
    choices: row.choices.map((side, i) => side.filter((p) => p.x === (i ? 6 : 3) && p.y === 4)),
  }
  const blocked = { visible: [true, true], reason: 'foreign' }
  const hidden = { visible: [false, true], reason: 'hidden' }
  const poses = [forced, blocked, forced, hidden, forced]
  const rows = poses.map(() => ({}))
  comparePairs(poses, rows, 10)
  assert.ok(rows.slice(0, 4).every((r) => !r.both))
  assert.equal(rows[4].audit.exact, 0)
  assert.deepEqual(rows[4].width.cells, [43, 46])
  assert.ok(rows[4].width.edits.every(([q]) => q !== 46))
})

test('a shared bias moves with a changing eye vector but rejects a transient tilt', () => {
  const pose = (dx, dy, allowed) => {
    const x = Math.round(dx) + 2
    return {
      visible: [true, true],
      anchors: [
        { x: 2.5, y: 2.5 },
        { x: 2.5 + dx, y: 2.5 + dy },
      ],
      choices: [[{ x: 2, y: 2, cost: 0 }], allowed.map((v) => ({ x, y: 2 + v, cost: (v - dy) ** 2 }))],
      removed: [],
      previous: new Map(),
      colors: [10, 11],
    }
  }
  const solve = (poses) => {
    const rows = poses.map(() => ({}))
    comparePairs(poses, rows, 10)
    return rows
  }
  const start = pose(3.4, -0.2, [0, -1]),
    end = pose(3.6, -0.2, [0, -1])
  const rows = solve([start, pose(3.45, -0.2, [-1]), end])
  assert.deepEqual(
    rows.map((r) => r.shared.cells),
    [
      [22, 15],
      [22, 15],
      [22, 16],
    ],
  )
  assert.deepEqual(
    solve([start, end]).map((r) => r.shared.cells),
    [
      [22, 25],
      [22, 26],
    ],
  )
  const turn = solve([pose(3.5, -0.2, [-1]), pose(3.5, 0.2, [0, 1])])
  assert.ok(turn.every((r) => r.both && !r.shared))
  const crossing = solve([pose(3.9, -0.2, [-1]), pose(4, 0, [0])])
  assert.ok(crossing.every((r) => r.both && !r.shared))
})

test('a one-row gap may exist in every pose without a single continuous clear path', () => {
  const poses = [liftingPose(3), liftingPose(3)]
  // The projected pair is stationary. A change of row would violate either step rule.
  for (const center of [false, true]) {
    assert.deepEqual(
      gapEvidence(poses, [0, 0], center, ([p], i) => p.y === 2 + i),
      { blocked: [], minimum: 1 },
    )
    assert.deepEqual(
      gapEvidence(poses, [0, 0], center, (_, i) => i === 1),
      { blocked: [1], minimum: 1 },
    )
    assert.deepEqual(
      gapEvidence(poses, [0, 0], center, ([p]) => p.y === 2),
      { blocked: [], minimum: 0 },
    )
  }
})
