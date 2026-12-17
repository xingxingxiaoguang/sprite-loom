import test from 'node:test'
import assert from 'node:assert/strict'
import { projectedFace, visibleCells } from '../../src/pipeline/redraw/visibility.js'
import { addDepth, depthEdges } from '../../src/pipeline/redraw/boundaries.js'
import {
  formPass,
  formTable,
  geometryLayer,
  layerSettings,
  shadeLevels,
} from '../../src/pipeline/redraw/form.js'
import { colorStyle } from '../../src/pipeline/redraw/paint.js'
import { projectRun } from '../fixtures/project-run.js'
import { skinFixture } from '../fixtures/skin-fixture.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

function panel(x, y, w, h, z, id) {
  const p = (u, v) => [u, v, z(u, v)]
  const a = p(x, y),
    b = p(x + w, y),
    c = p(x + w, y + h),
    d = p(x, y + h)
  return [projectedFace(id, [a, b, c]), projectedFace(id + 1, [a, c, d])]
}
function probe(faces, n = 8) {
  const nodes = Array.from({ length: n * n }, (_, q) => ({ q, t: 0, area: 0 }))
  const spatial = []
  for (const face of visibleCells(faces, n).values())
    for (const part of face.parts) {
      const p = nodes[part.q]
      p.area += part.area
      addDepth(p, face, part, 1)
    }
  for (let i = 0; i < n * n; i++) {
    if (i % n) spatial.push([i, i - 1])
    if (i >= n) spatial.push([i, i - n])
  }
  const grid = Int32Array.from(nodes, (_, i) => i)
  return depthEdges(nodes, spatial, [grid], n)
}
test('large slopes and continuous folds do not produce occlusion lines', () => {
  const fold = [
    ...panel(0, 0, 3.25, 8, (x) => x * 8, 0),
    ...panel(3.25, 0, 4.75, 8, (x) => 26 - 3 * (x - 3.25), 2),
  ]
  assert.equal(probe(fold).length, 0)
  assert.equal(probe(panel(0, 0, 8, 8, (x, y) => x * 6 + y * 4, 0)).length, 0)
})
test('an occlusion separates equal colors with subpixel motion on a sloping surface', () => {
  for (const x of [3, 3.125, 3.45, 3.75, 4]) {
    const z = (x, y) => x * 2 - y
    const edges = probe([...panel(0, 0, 8, 8, z, 0), ...panel(0, 0, x, 8, (x, y) => z(x, y) + 5, 2)])
    assert.equal(edges.length, 8)
    for (const [front, back] of edges) {
      assert.equal(front + 1, back)
      assert.equal(back % 8, Math.round(x))
    }
  }
})
test('a pin and the exterior do not trigger internal lines', () => {
  assert.equal(probe([...panel(1.3, 1.3, 5, 5, () => 2, 0), ...panel(3, 3, 1, 1, () => 7, 2)]).length, 0)
})

test('independent shade selection keeps broad dark, mid and lit regions on a single material', () => {
  const nodes = Array.from({ length: 27 }, (_, i) => ({
    area: 1,
    light: [-0.3, 0.38, 0.88][Math.floor(i / 9)],
  }))
  const shape = { neighbors: nodes.slice(1).map((_, i) => [i + 1, i]), tracks: [] }
  const result = shadeLevels(nodes, shape, layerSettings({}).light)
  assert.deepEqual(
    [...result],
    nodes.map((_, i) => Math.floor(i / 9)),
  )
  for (const p of nodes) p.light = 0.38
  assert.ok(shadeLevels(nodes, shape, layerSettings({}).light).every((v) => v === 1))
})

test('time links suppress threshold chatter but admit a real change of light', () => {
  const solve = (middle, temporal) =>
    Array.from(
      shadeLevels(
        [-0.4, middle, -0.4].map((light) => ({ area: 1, light })),
        {
          neighbors: [],
          tracks: [
            [0, 1, 1],
            [1, 2, 1],
          ],
        },
        layerSettings({ light: { temporal } }).light,
      ),
    )
  assert.deepEqual(solve(0.16, 0), [0, 1, 0])
  assert.deepEqual(solve(0.16, 1), [0, 0, 0])
  assert.deepEqual(solve(0.99, 1), [0, 2, 0])
})

function splitSurface(style) {
  const n = 8,
    faces = [...panel(0, 0, 8, 8, () => 0, 0), ...panel(0, 0, 4, 8, () => 5, 2)]
  const nodes = Array.from({ length: n * n }, (_, q) => {
    const votes = new Float64Array(style.groups.length)
    votes[4] = 1
    return { q, t: 0, area: 0, light: 0.35, votes }
  })
  const spatial = [],
    slots = [Int32Array.from(nodes, (_, i) => i)]
  for (const f of visibleCells(faces, n).values())
    for (const part of f.parts) {
      const p = nodes[part.q]
      p.area += part.area
      addDepth(p, f, part, 1)
    }
  for (let i = 0; i < n * n; i++) {
    if (i % n) spatial.push([i, i - 1])
    if (i >= n) spatial.push([i, i - n])
  }
  return { nodes, slots, spatial, motion: [] }
}

test('occlusion cuts stop smoothing regardless of the order faces reached the cells', () => {
  const style = { ...formTable(), settings: layerSettings({}) }
  const graph = splitSurface(style)
  const reverse = (i) => graph.nodes.length - 1 - i
  const reversed = {
    nodes: graph.nodes.slice().reverse(),
    slots: graph.slots.map((row) => row.map(reverse)),
    spatial: graph.spatial.map((pair) => pair.map(reverse)),
    motion: [],
  }
  for (const input of [graph, reversed]) {
    const { neighbors, barriers } = geometryLayer(input, 8, style.settings.geometry)
    assert.equal(barriers.length, 8)
    assert.equal(neighbors.length, input.spatial.length - 8)
    const left = (i) => input.nodes[i].q % 8 < 4
    for (const [i, j] of neighbors) assert.equal(left(i), left(j))
  }
})

test('equal pigments at an occlusion receive ink only on the rear side', () => {
  const n = 8
  const style = { ...formTable(), settings: layerSettings({}) }
  const graph = splitSurface(style)
  const { maps, report } = formPass(graph, n, style)
  assert.equal(report.edges, n)
  for (let i = 0; i < 64; i++) assert.equal(maps.tones[0][i] !== maps.joint[0][i], i % 8 === 4)
  style.settings.ink = false
  const noInk = formPass(graph, n, style).maps
  assert.deepEqual(noInk.joint, maps.tones)
  for (const k of ['geometry', 'flat', 'light']) assert.deepEqual(noInk[k], maps[k])
})
test('reject incompatible or ambiguous layered settings', () => {
  for (const layers of [
    true,
    null,
    { flat: { temporal: -1 } },
    { light: { thresholds: [0.4, 0.1] } },
    { geometry: { minSpan: 0 } },
    { stray: 1 },
    { light: { temporal: 5 } },
  ])
    assert.throws(() => colorStyle({ layers }))
  assert.throws(() => colorStyle({ layers: {}, palette: ['#111111', '#dddddd'] }))
  assert.throws(() =>
    colorStyle({
      layers: {},
      ramps: [{ base: '#111111', shades: ['#000011', '#000012', '#000013', '#000014', '#000015'] }],
    }),
  )
})
test('layered CLI rerenders leave the protected layers identical and never paint outside geometry', async (t) => {
  const { dir, run } = projectRun(t)
  writeFileSync(join(dir, 'moving.glb'), new Uint8Array(await skinFixture()))
  const project = {
    source: 'moving.glb',
    size: 32,
    outline: true,
    layout: 'trim',
    actions: [{ id: 'move', clip: 'test', loop: true, frames: 4 }],
  }
  function bake(name, layers, extra = {}) {
    const job = { actors: [{ id: 'sample', project }], layers, ...extra }
    const out = run(['-', name], job, 0, 'redraw')
    assert.ok(out.ok)
    const read = (k) => {
      const p = readActionSet(k === 'game' ? out.games[0] : join(dir, name, 'sample', 'layers', k))
      return p.action('move').frames.map((f) => p.pixels(f))
    }
    return {
      game: read('game'),
      geometry: read('geometry'),
      flat: read('flat'),
      light: read('light'),
      tones: read('tones'),
    }
  }
  const first = bake('a', {})
  const light = bake('b', { light: { thresholds: [-0.25, 0.15], temporal: 0 } })
  const color = bake(
    'c',
    { flat: { spatial: 0 } },
    { ramps: [{ base: '#00ffff', shades: ['#0f002f', '#300060', '#800080', '#dd50df', '#ffacdf'] }] },
  )
  const debug = bake('d', {}, { compare: true })
  assert.deepEqual(first, debug)
  assert.deepEqual(first.geometry, light.geometry)
  assert.deepEqual(first.flat, light.flat)
  assert.notDeepEqual(first.light, light.light)
  assert.deepEqual(first.geometry, color.geometry)
  assert.deepEqual(first.light, color.light)
  assert.notDeepEqual(first.flat, color.flat)
  for (let i = 0; i < 4; i++)
    for (let q = 3; q < 32 * 32 * 4; q += 4) {
      assert.equal(first.geometry[i][q], first.flat[i][q])
      assert.equal(first.geometry[i][q], first.light[i][q])
      assert.equal(first.game[i][q], first.tones[i][q])
      assert.equal(first.game[i][q], color.game[i][q])
      assert.equal(first.game[i][q], light.game[i][q])
    }
})
