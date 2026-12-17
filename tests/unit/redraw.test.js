import test from 'node:test'
import assert from 'node:assert/strict'
import { visibleCells, linkSurfaces, projectedFace } from '../../src/pipeline/redraw/visibility.js'
import { expand, energy, solve } from '../../src/pipeline/redraw/cut.js'
import { shadowQuery } from '../../src/pipeline/redraw/shadow.js'
import { projectRun } from '../fixtures/project-run.js'
import { skinFixture } from '../fixtures/skin-fixture.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import { join } from 'node:path'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { colorStyle, inkTable } from '../../src/pipeline/redraw/paint.js'

const tri = (id, a, b, c) => projectedFace(id, [a, b, c])
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
function totals(faces, n = 2) {
  const view = visibleCells(faces, n)
  return faces.map((f) => view.get(f.id)?.parts.reduce((s, p) => s + p.area, 0) ?? 0)
}
test('a triangle between sample centers still contributes its entire visible area', () => {
  const thin = tri(1, [0.01, 0, 0], [0.02, 0, 0], [0.02, 2, 0])
  close(totals([thin])[0], 0.01)
  const cover = tri(2, [0, 0, 1], [2, 0, 1], [0, 2, 1])
  close(totals([thin, cover])[0], (0.02 * 0.02) / (2 * 201))
})
test('resolve depth crossings inside a pixel and retain the earliest coplanar face', () => {
  const a = tri(0, [0, 0, 0], [2, 0, 0], [0, 2, 0])
  const b = tri(1, [0, 0, -0.5], [2, 0, 1.5], [0, 2, -0.5])
  const c = tri(2, [0, 0, 0], [2, 0, 0], [0, 2, 0])
  const areas = totals([a, b, c], 1)
  close(areas[0], 0.5)
  close(areas[1], 0.5)
  close(areas[2], 0)
})
test('track fractions of a moving surface, excluding occluded parts and other faces', () => {
  const pose = (x) => tri(0, [x, 0, 0], [x + 1, 0, 0], [x, 1, 0])
  const block = tri(1, [1, 0, 1], [2, 0, 1], [1, 1, 1])
  const a = visibleCells([pose(0)], 2)
  const b = visibleCells([pose(0.5)], 2)
  const c = visibleCells([pose(0.5), block], 2)
  const edges = []
  linkSurfaces(a, b, (p, q, w) => edges.push([p, q, w]))
  assert.deepEqual(edges.sort(), [
    [0, 0, 0.375],
    [0, 1, 0.125],
  ])
  let s = 0
  linkSurfaces(a, c, (_p, _q, w) => (s += w))
  close(s, 0.375)
})

test('each palette expansion matches exhaustive keep/switch choices across a loop', () => {
  let seed = 42
  const rnd = () => ((seed = (1664525 * seed + 1013904223) >>> 0) >>> 12) / 1048576
  for (let r = 0; r < 60; r++) {
    const costs = Array.from({ length: 7 }, () => [rnd(), rnd(), rnd()])
    const edges = costs.map((_, i) => [i, (i + 1) % 7, rnd()])
    edges.push([2, 5, 0.7])
    const degree = new Float64Array(7)
    for (const [i, j, w] of edges) {
      degree[i] += w
      degree[j] += w
    }
    const labels = costs.map(() => Math.floor(rnd() * 3)),
      alpha = r % 3
    let best = Infinity
    for (let m = 0; m < 128; m++)
      best = Math.min(
        best,
        energy(
          costs,
          edges,
          labels.map((k, i) => (m & (1 << i) ? alpha : k)),
        ),
      )
    const start = energy(costs, edges, labels)
    const gain = expand(costs, edges, labels, alpha, degree)
    close(energy(costs, edges, labels), best)
    close(start - best, gain)
  }
})
test('two individually weak observations can change together against a fixed boundary', () => {
  assert.deepEqual(
    solve(
      [
        [1, 0],
        [0.2, 0],
        [0.2, 0],
      ],
      [
        [0, 1, 0.6],
        [1, 2, 0.6],
      ],
      [1, 0, 0],
    ),
    [1, 1, 1],
  )
})
test('oblique shadow lookup clips a blocker at its true edges', () => {
  const blocker = tri(1, [0, 0, 1], [1, 0, 1], [0, 1, 1])
  const shadow = shadowQuery([blocker], 1)
  assert.ok(shadow(2, 0.721, 1.031, 0))
  assert.ok(!shadow(1, 0.721, 1.031, 0))
  assert.ok(!shadow(2, 0.719, 1.031, 0))
  assert.ok(!shadow(2, 0.721, 1.031, 1))
})
test('indexed transfer across large mirrored faces conserves shared area', () => {
  const left = visibleCells([tri(0, [0, 0, 0], [0, 20, 0], [20, 0, 0])], 32)
  const right = visibleCells([tri(0, [1.25, 2, 0], [1.25, 26, 0], [25.25, 2, 0])], 32)
  for (const [a, b] of [
    [left, right],
    [right, left],
  ]) {
    let area = 0
    linkSurfaces(a, b, (_i, _j, w) => (area += w))
    close(area, 200)
  }
})

test('unlisted animated GLB with custom inks and four views delivers identical sprites with and without reference', async (t) => {
  const { dir, run, detach } = projectRun(t)
  writeFileSync(join(dir, 'moving.glb'), new Uint8Array(await skinFixture()))
  const palette = ['#170d30', '#26836d', '#c8caa4', '#fdf9df']
  const project = {
    source: 'moving.glb',
    layout: 'trim',
    size: 32,
    outline: true,
    direction: { ids: ['N', 'W', 'S', 'E'], yaw: 0.33, pitch: 0.15 },
    actions: [
      { clip: 'test', id: 'go', loop: true, frames: 4 },
      {
        clip: 'test',
        id: 'hold',
        loop: false,
        frames: 2,
        sourceSeconds: [0, 0.25],
        durationsUs: [200000, 61000],
      },
    ],
  }
  const job = { actors: [{ id: 'test', project }], palette }
  const output = run(['-', 'clip'], job, 0, 'redraw')
  assert.ok(output.ok)
  assert.match(readFileSync(output.review, 'utf8'), /data:image\/png;base64,/)
  const compared = run(['-', 'comparison'], { ...job, compare: true }, 0, 'redraw')
  for (const name of ['actions.json', 'atlas.png'])
    assert.deepEqual(readFileSync(join(output.games[0], name)), readFileSync(join(compared.games[0], name)))
  const pack = readActionSet(detach('clip/test'))
  const colors = new Set([0, ...inkTable(palette).map((c) => c.rgba)])
  assert.equal(pack.action('hold').durationUs, 261000)
  for (const d of project.direction.ids) {
    const frames = pack.action('go').frames.map((f) => pack.pixels(f, d))
    assert.ok(frames.some((f) => !f.equals(frames[0])))
    for (const bytes of frames)
      for (let k = 0; k < bytes.length; k += 4) assert.ok(colors.has(bytes.readUInt32LE(k)))
  }
  const {
    actors: [{ clips }],
  } = JSON.parse(readFileSync(compared.stats))
  assert.equal(clips.length, 8)
  for (const { energies: e, shared, area } of clips) {
    assert.ok(shared > 0 && shared <= area + 1e-8)
    assert.ok(e.joint <= e.spatial + 1e-8)
  }
  assert.equal(run(['-', 'clip'], job, 1, 'redraw').ok, false)
  const bad = {
    ...job,
    actors: [...job.actors, { id: 'oops', project: { ...project, source: 'absent.glb' } }],
  }
  assert.equal(run(['-', 'failed'], bad, 1, 'redraw').ok, false)
  assert.equal(existsSync(join(dir, 'failed')), false)
})
test('reject ambiguous swatches, stale reviews and unsafe names before writing any actors', (t) => {
  const { run } = projectRun(t)
  assert.throws(() => inkTable(['#ABCDEF', '#abcdef']))
  assert.throws(() => inkTable(['red', '#abcdef']))
  for (const actor of [
    { id: '../out', project: { source: 'x.glb' } },
    { id: 'x', project: { source: 'x.glb', actions: [{ reviews: [] }] } },
  ])
    assert.equal(run(['-', 'bad'], { actors: [actor] }, 1, 'redraw').ok, false)
})

test('unlit pigment selects one reusable ramp regardless of light and shadow', () => {
  const deep = '#201437'
  const ramps = [
    { base: '#ffaa00', shades: [deep, '#621c58', '#de6a42', '#e9a20a', '#ffffdb'] },
    { base: '#00aaff', shades: [deep, '#363e84', '#317e90', '#64cfdf', '#ffffdb'] },
  ]
  const { palette, target } = colorStyle({ ramps })
  assert.equal(palette.length, 8)
  assert.deepEqual(target(0xff00baff, 0.45, 0.9, false), [222, 106, 66])
  assert.deepEqual(target(0xff00baff, 0.45, 0.9, true), [98, 28, 88])
  assert.deepEqual(target(0xffffba00, 0.45, 0.9, true), [54, 62, 132])
  assert.deepEqual(target(0xffffba00, 0.45, 0.2, false), [255, 255, 219])
  assert.throws(() => colorStyle({ ramps, palette }))
  assert.throws(() => colorStyle({ ramps: [...ramps, ramps[0]] }))
  assert.throws(() => colorStyle({ ramps: [{ base: deep, shades: [deep] }] }))
})
