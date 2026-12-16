import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { light } from '../../src/pipeline/render/raster.js'
import { lightRays, organize, shadowEvidence, halfShade } from '../fixtures/surface-shadows.js'
import { shadowCut } from '../fixtures/shadow-cut.js'

function probe(distance, shift, present = true) {
  const x = new Vector3(0, 1, 0).cross(light).normalize()
  const y = light.clone().cross(x)
  const pos = (a, b, c) =>
    new Vector3(...shift).addScaledVector(x, a).addScaledVector(y, b).addScaledVector(light, c).toArray()
  const vertices = [
    pos(-1, -1, 0),
    pos(1, -1, 0),
    pos(0, 1, 0),
    pos(-0.001, -0.001, distance),
    pos(0.001, -0.001, distance),
    pos(0, 0.001, distance),
  ]
  return lightRays(vertices.flat(), [0, 1, 2, 3, 4, 5], [0, 1, +present], 1)
}
test('subpixel blockers follow the actual ray across bin boundaries', () => {
  for (const shift of [
    [0, 0, 0],
    [7.1, -2.73, 10],
  ]) {
    const cast = probe(1, shift)
    assert.ok(cast(1, [0.25, 0.25, 0.5]))
    assert.ok(!cast(1, [0.24, 0.26, 0.5]))
    assert.ok(!cast(2, [0.25, 0.25, 0.5]))
    for (const d of [-1, 0, 0.49]) assert.ok(!probe(d, shift)(1, [0.25, 0.25, 0.5]))
    assert.ok(!probe(2, shift, false)(1, [0.25, 0.25, 0.5]))
  }
})

test('two-label surface cut agrees with exhaustive search including cycles and hard vetoes', () => {
  const pairs = [
    [0, 1, 0.35],
    [1, 2, 0.35],
    [2, 0, 0.35],
    [1, 3, 0.22],
    [2, 3, 0.22],
    [0, 3, 0.22],
  ]
  for (const a of [0, 0.25, 0.5, 0.75, 1])
    for (const b of [0, 0.3, 0.7, 1]) {
      const p = [a, b, 1, 0]
      const energy = (bits) =>
        p.reduce((s, r, i) => s + (bits[i] ? (r === 0 ? Infinity : 1 - r) : r), 0) +
        pairs.reduce((s, [i, j, c]) => s + (bits[i] !== bits[j] ? c : 0), 0)
      const all = Array.from({ length: 16 }, (_, v) => energy(p.map((_, i) => (v >> i) & 1)))
      assert.ok(Math.abs(energy(shadowCut(p, pairs)) - Math.min(...all)) < 1e-9)
    }
  assert.deepEqual([...shadowCut([0.5, 0.5], [[0, 1, 0.22]])], [0, 0])
})

function frame(q, shadows, face = 1) {
  return {
    cells: new Map([[q, { q, id: 1, face, color: 10, dark: 5, hits: 10, shadows }]]),
    project: () => q,
  }
}
test('moving shadow patch closes the loop only on mutual face matches and cannot paint a reveal', () => {
  const list = [frame(2, 2), frame(3, 10), frame(4, 10)]
  const changed = (loop) => organize(list, 8, loop).edits.map((e) => e.joint.length)
  assert.deepEqual(changed(false), [0, 1, 1])
  assert.deepEqual(changed(true), [1, 1, 1])
  list[0] = frame(2, 0)
  assert.deepEqual(changed(true), [0, 1, 1])
  list[0] = frame(2, 2, 2)
  assert.deepEqual(changed(true), [0, 1, 1])
  list[0] = frame(2, 2)
  list[0].project = () => 1
  assert.equal(organize(list, 8, true).links.size, 1)
  assert.deepEqual(changed(true), [0, 1, 1])
})
test('spatial support stops at a row break, a material boundary or a different shade', () => {
  const a = frame(0, 4).cells.get(0)
  const joined = (extra) => {
    const b = { ...a, q: 1, shadows: 10, ...extra }
    return organize(
      [
        {
          cells: new Map([
            [a.q, a],
            [b.q, b],
          ]),
        },
      ],
      4,
      false,
    ).edits[0].joint.length
  }
  assert.equal(joined(), 2)
  assert.equal(joined({ id: 2 }), 1)
  assert.equal(joined({ color: 20 }), 1)
  assert.equal(joined({ dark: 6 }), 1)
  a.q = 3
  assert.equal(joined({ q: 4 }), 1)
})

test('texture votes use the fine winning pigment and keep ambiguous lower tones unchanged', () => {
  const color = 0xff998877,
    dark = 0xff554433
  const batch = { start: 0, count: 3, sample: (a, b, c, r, u, w, band) => (band === 2 ? color : dark) }
  const cache = {
    topology: [0, 1, 2],
    triangles: 1,
    layouts: [{ batches: [batch], faceStart: 0, start: 0 }],
    positions: [[0, 0, 0, 2, 0, 0, 0, 2, 0]],
  }
  const measure = shadowEvidence(cache, { zoom: 1, right: 1, left: 0 }, 1)
  const grid = (s) => ({ faces: new Uint32Array(s * s).fill(1), rgba: new Uint32Array(s * s).fill(color) })
  const views = {
    automatic: { face: [1], color: [color], cover: [1] },
    grid: grid(4),
    refined: [8],
    details: { 8: grid(8) },
    data: new Float64Array([0, 0, 0, 0.5, 2, 0, 0, 0.5, 0, 2, 0, 0.5]),
  }
  const cell = () => measure(0, views).cells.get(0)
  assert.equal(cell().hits, 64)
  assert.equal(cell().dark, dark)
  batch.sample = (a, b, c, r, u, w, band) => (band === 2 ? color : dark + Number(w > 0.25))
  assert.equal(cell(), undefined)
  views.details[8].faces.fill(0)
  batch.sample = (a, b, c, r, u, w, band) => (band === 2 ? color : dark)
  assert.equal(cell().hits, 16)
})

test('half shade keeps the original pigment boundary when a full step would merge it', () => {
  const high = 0xfffecb86,
    low = 0xffaa8862
  assert.equal(halfShade(high, low), 0xffd4aa74)
  assert.equal(halfShade(low, low), low)
})
