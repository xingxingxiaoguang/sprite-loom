// Fixed-position style study for two marked, opaque, solid-color sources.
// Visibility is measured before the motion fit. Permission to edit remains
// with the existing paired stroke solver and its checks on the final pose.
import assert from 'node:assert/strict'
import { hex } from '../../src/pipeline/render/votes.js'
import { contrast } from './structure.js'
import { triangle, total, visible } from './visible-polygons.js'
import { drawPair, eyeVector } from './eye-pairs.js'
import { gapEvidence, sharedBias } from './eye-elastic.js'

export function inkSource(cache, eyes, n) {
  const tags = [],
    colors = [],
    points = new Set()
  const { topology } = cache
  for (const l of cache.layouts)
    for (const b of l.batches) {
      assert.ok(!b.sample && b.source?.tag)
      for (let i = b.start; i < b.start + b.count; i += 3) {
        const face = l.faceStart + 1 + i / 3
        const tag = (tags[face] = b.source.tag(i))
        const side = eyes.indexOf(tag)
        if (side < 0) continue
        const color = b.ramp[0] >>> 0
        if (colors[side] !== undefined) assert.equal(colors[side], color)
        colors[side] = color
        for (let j = 0; j < 3; j++) points.add(topology[(face - 1) * 3 + j])
      }
    }
  assert.ok(eyes.length === 2 && eyes[0] !== eyes[1] && eyes.every((_, i) => colors[i] >>> 24 === 255))
  function measure({ data, delta, grid, automatic }) {
    assert.ok(delta === null, 'expected raw projection')
    const ranges = [0, 1].map((axis) => {
      const v = Array.from(points, (i) => data[4 * i + axis])
      assert.ok(Math.min(...v) >= 0 && Math.max(...v) <= n, 'source outside the study canvas')
      return [Math.min(...v), Math.max(...v)]
    })
    const triangles = []
    for (let i = 0; i < topology.length; i += 3) {
      const ids = [topology[i], topology[i + 1], topology[i + 2]]
      if (
        ranges.some(
          ([lo, hi], a) => ids.every((v) => data[4 * v + a] < lo) || ids.every((v) => data[4 * v + a] > hi),
        )
      )
        continue
      const vertices = ids.map((v) => [data[4 * v], data[4 * v + 1], data[4 * v + 2]])
      const t = triangle(vertices, tags[i / 3 + 1], i / 3)
      if (t) triangles.push(t)
    }
    function counts(faces) {
      const out = [0, 0]
      for (const f of faces)
        if (f) {
          const side = eyes.indexOf(tags[f])
          if (side >= 0) out[side]++
        }
      return out
    }
    return {
      representative: counts(automatic.face),
      samples: counts(grid.faces),
      area: eyes.map((tag) => total(visible(triangles, tag))),
    }
  }
  return { colors, measure }
}

// An incomplete interval cannot be repaired by sprinkling individual marks.
export function inkRun(rows, colors) {
  const support = {}
  for (const key of ['representative', 'samples', 'area'])
    support[key] =
      rows.length > 0 &&
      rows.every(
        (r) =>
          r[key].length === 2 && r[key].every((x) => Number.isFinite(x) && x > (key === 'area' ? 1e-8 : 0)),
      )
  if (!support.area || rows.some((r) => !r.shared || !r.visible.every(Boolean))) return { support, draws: [] }
  const draws = rows.map(({ shared, fixed, pixels }) => {
    const edits = new Map(shared.edits)
    shared.cells.forEach((q, i) => {
      assert.equal(pixels[q] >>> 24, 255)
      if (fixed?.[i] !== undefined) {
        assert.equal(q, fixed[i])
        assert.ok(!edits.has(q))
      } else if (colors[i] === pixels[q]) edits.delete(q)
      else edits.set(q, colors[i])
    })
    return { cells: shared.cells, edits: [...edits] }
  })
  return { support, draws }
}

// Brow labels are evaluation-only. Inspect the full native-resolution patch,
// including the cleanup of the old eye positions.
export function readEdges(pixels, draw, n, brows) {
  const patch = new Map(draw.edits)
  const get = (q) => patch.get(q) ?? pixels[q]
  const edges = []
  for (const q of draw.cells) {
    const x = q % n
    const eye = hex(get(q))
    for (const p of [q - n, x < n - 1 ? q + 1 : -1, q + n, x ? q - 1 : -1]) {
      const c = get(p)
      if (!(c >>> 24)) continue
      const other = hex(c)
      edges.push({ q, p, brow: brows.includes(p), eye, other, ...contrast(eye, other) })
    }
  }
  return edges
}

// Diagnostic lower bound after a failed comparison. Replay the frozen
// shared bias and motion constraints without changing any rendered marks.
export function edgeBounds(samples, frames, colors, n) {
  const { shared } = frames[0]
  const bias = sharedBias({ shared, target: eyeVector(samples[0].anchors) }, n)
  const result = {}
  for (const key of ['shared', 'ink']) {
    const weak = (edges) => edges.some((e) => e.light < 0.1)
    const actual = frames.filter((r) => weak(r[key].edges)).length
    const { blocked, minimum } = gapEvidence(samples, bias, shared.via === 'center', (pair, i) => {
      const sample = samples[i]
      const draw = drawPair(key === 'ink' ? { ...sample, colors } : sample, pair, n)
      return weak(readEdges(frames[i].pixels, draw, n, []))
    })
    assert.ok(blocked.length <= minimum && minimum <= actual)
    result[key] = { actual, minimum, blocked: blocked.map((i) => frames[0].interval[0] + i) }
  }
  return result
}
