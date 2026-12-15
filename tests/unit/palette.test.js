import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { resolvePixels } from '../../src/pipeline/render/resolve.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'

test('editing just the four A votes can switch a 4/5/7 ballot from B to C at every density', () => {
  const A = 0xff141414,
    B = 0xff282828,
    C = 0xfffafafa,
    D = 0xff3535f2
  for (const density of [4, 8, 16]) {
    const solve = resolvePixels(1, 4, { primitive: [0, 1], textured: [false, density > 4] })
    function render(accent) {
      const grid = (n) => ({
        minified: [0, +(density === 16)],
        bands: new Uint8Array(n * n).fill(2),
        faces: new Uint32Array(n * n).fill(1),
        rgba: Uint32Array.from({ length: n * n }, (_, i) => (i % 16 < 4 ? accent : i % 16 < 9 ? B : C)),
      })
      let used = 4
      const result = solve(grid(4), (_, n) => {
        used = n
        return grid(n)
      })
      assert.equal(used, density)
      return result
    }
    const base = render(A),
      edit = render(D)
    assert.equal(base.color[0], B)
    assert.equal(edit.color[0], C)
    for (const key of ['cover', 'owner', 'face']) assert.deepEqual(base[key], edit[key])
    assert.deepEqual(render(A), base)
  }
})

test('different texels share an exact highlight, but an equally bright occluder votes separately', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const map = new T.DataTexture(new Uint8Array([240, 240, 240, 255, 250, 250, 250, 255]), 2, 1)
  const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map }))
  const front = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  scene.add(back, front)
  back.position.set(0.5, 0.5, 0)
  function pose(t) {
    const frame = Math.round(t * 4)
    front.position.set(0.5, 0.5, frame === 2 ? 1 : -1)
    const normal = back.geometry.attributes.normal
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, frame ? 1 : 0, frame ? 0 : 1)
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, pose }, 4)
  const probes = traceSurface(cache, camera, {
    size: 1,
    loop: false,
    anchor: 'color',
    votes: true,
    points: [1, 2, 3, 4].map((frame) => ({ frame, x: 0, y: 0 })),
  })
  const [base, highlight, blocked, reveal] = probes.map((p) => p.source.pixel)
  const list = (p) => p.votes.sources.map((s) => [s.texel, s.band, s.exact, s.nearest])
  assert.equal(base.grid, 8)
  assert.deepEqual(list(base), [['#f0f0f0', 2, 32, [3, 3]]])
  assert.equal(highlight.grid, 4)
  assert.equal(highlight.color, '#ffffff')
  assert.deepEqual(list(highlight), [
    ['#f0f0f0', 3, 8, [1, 1]],
    ['#fafafa', 3, 8, [2, 1]],
  ])
  assert.equal(blocked.color, highlight.color)
  assert.deepEqual(list(blocked), [[null, 2, 16, [1, 1]]])
  assert.deepEqual(reveal, highlight)
})

// Each output pixel spans two texels. The first pair shares a group but
// not its source color. The second shares a color across a group boundary.
function movingSwatches({ flip = false, shared = false } = {}) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const data = new Uint8Array([240, 250, 250, 250].flatMap((v) => [v, v, v, 255]))
  const map = new T.DataTexture(data, 4, 1)
  if (flip) {
    map.repeat.x = -1
    map.offset.x = 1
  }
  const card = new T.Mesh(new T.PlaneGeometry(2, 1), new T.MeshBasicMaterial({ map }))
  const front = new T.Mesh(new T.PlaneGeometry(1, 1), shared ? card.material : new T.MeshBasicMaterial())
  scene.add(card, front)
  const normal = card.geometry.attributes.normal
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0)
  function pose(t) {
    const i = Math.round(t * 4)
    card.position.set(i === 0 ? 1 : 2, 2.5, 0)
    front.position.set(2.5, 2.5, i === 2 ? 1 : -1)
    scene.updateMatrixWorld(true)
  }
  const surfaceRef = (obj, m) => ({ mesh: obj === card ? 3 : 5, material: m === card.material ? 0 : 1 })
  const cache = captureGeometry({ scene, pose, surfaceRef }, 4)
  return { cache, camera }
}

const colorGroups = [
  { id: 'cloth', material: 0, rect: [0, 0, 2, 1] },
  { id: 'hair', material: 0, rect: [2, 0, 1, 1] },
  { id: 'belt', material: 0, rect: [3, 0, 1, 1] },
]

test('one texture partition distinguishes shared highlights from cross-group matches after motion and occlusion', () => {
  const { cache, camera } = movingSwatches()
  const request = {
    size: 4,
    loop: false,
    votes: true,
    anchor: 'color',
    points: [0, 1].map((x) => ({ frame: 1, x, y: 1, targets: [2, 3, 4] })),
  }
  const before = traceSurface(cache, camera, request)
  const after = traceSurface(cache, camera, { ...request, colorGroups })
  const pixels = (track) => [track.source, ...track.targets].map((s) => s.pixel)
  const [cloth, mixed] = after.map(pixels)
  for (const p of cloth) {
    assert.equal(p.votes.grouping?.status, 'single')
    assert.deepEqual(
      p.votes.sources.map((s) => [s.group, s.texel, s.exact]),
      [
        ['cloth', '#f0f0f0', 8],
        ['cloth', '#fafafa', 8],
      ],
    )
  }
  assert.deepEqual(
    mixed.map((p) => p.x),
    [1, 2, 2, 2],
  )
  assert.deepEqual(
    mixed.map((p) => p.votes.grouping.status),
    ['mixed', 'mixed', 'unassigned', 'mixed'],
  )
  for (const p of [mixed[0], mixed[1], mixed[3]]) {
    assert.deepEqual(
      p.votes.sources.map((s) => [s.group, s.texel, s.exact]),
      [
        ['hair', '#fafafa', 8],
        ['belt', '#fafafa', 8],
      ],
    )
  }
  assert.equal(after[1].targets[1].status, 'occluded')
  assert.equal(mixed[2].votes.sources[0].group, null)
  for (const list of [before, after])
    for (const p of list.flatMap(pixels)) {
      delete p.votes.sources
      delete p.votes.grouping
    }
  assert.deepEqual(after, before)
})

test('group scans count only visible cells and never fold unassigned votes into the named group', () => {
  const { cache, camera } = movingSwatches()
  const run = (regions) =>
    traceSurface(cache, camera, { size: 4, loop: false, points: 'groups', colorGroups: regions })
  const frames = run(colorGroups)
  assert.deepEqual(
    frames.map(({ visible, single, shared, mixed, partial, unassigned }) => [
      visible,
      single,
      shared,
      mixed,
      partial,
      unassigned,
    ]),
    [
      // Before the card moves, the whole unpainted occluder shows at x=2.
      [3, 1, 1, 1, 0, 1],
      [2, 1, 1, 1, 0, 0],
      [2, 1, 1, 0, 0, 1],
      [2, 1, 1, 1, 0, 0],
    ],
  )
  assert.deepEqual(frames[1].examples.mixed, [2, 1])
  const partial = run(colorGroups.slice(0, 2))
  assert.deepEqual(
    partial.map((f) => f.partial),
    [1, 1, 0, 1],
  )
  assert.deepEqual(partial[0].groups, [{ id: 'cloth', pixels: 1, shared: 1, at: [0, 1] }])
  assert.throws(() => run(undefined), /colorGroups/)
  assert.throws(() => run([]), /regions/)
  for (const [patch, error] of [
    [{ rect: [3, 0, 2, 1] }, /超出/],
    [{ rect: [1, 0, 2, 1] }, /重叠/],
    [{ material: 1 }, /贴图/],
    [{ material: 2 }, /未找到/],
    [{ mesh: 4 }, /未找到/],
    [{ rect: [0, 0, 0, 1] }, /rect/],
    [{ rect: [0.5, 0, 1, 1] }, /rect/],
    [{ id: '' }, /id/],
    [{ typo: 1 }, /只接受/],
  ]) {
    assert.throws(() => run([colorGroups[0], { ...colorGroups[1], ...patch }]), error)
  }
})

test('a shared texture can be partitioned by source mesh and survives a UV transform', () => {
  const { cache, camera } = movingSwatches({ shared: true, flip: true })
  const request = { size: 4, loop: false, votes: true, points: [{ frame: 1, x: 0, y: 1 }] }
  const rules = [
    { id: 'coat', mesh: 3, material: 0, rect: [0, 0, 4, 1] },
    { id: 'cap', mesh: 5, material: 0, rect: [0, 0, 4, 1] },
  ]
  // The occluder shares the same texture through another source mesh.
  const [flipped] = traceSurface(cache, camera, { ...request, colorGroups })
  assert.deepEqual(
    flipped.source.pixel.votes.sources.map((s) => s.group),
    ['belt', 'hair'],
  )
  const [a] = traceSurface(cache, camera, {
    ...request,
    colorGroups: rules,
    points: [{ frame: 3, x: 2, y: 1, targets: [4] }],
  })
  assert.equal(a.source.pixel.votes.sources[0].group, 'cap')
  assert.equal(a.targets[0].pixel.votes.sources[0].group, 'coat')
})
