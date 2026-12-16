// Fixed-size, two-point study for solid, rigid ink only.
import { strokePlate, visibleRuns } from './model-strokes.js'
import { fixedPhase } from './stroke-phase.js'

function positions(anchor, n, allowed, side) {
  const result = []
  for (let y = Math.floor(anchor.y) - 2; y <= Math.floor(anchor.y) + 2; y++)
    for (let x = Math.floor(anchor.x) - 2; x <= Math.floor(anchor.x) + 2; x++) {
      if (x < 0 || x >= n || y < 0 || y >= n) continue
      const q = y * n + x
      const cost = (x + 0.5 - anchor.x) ** 2 + (y + 0.5 - anchor.y) ** 2
      if (cost <= 1.5 ** 2 && allowed(q)) result.push({ x, y, cost, local: allowed(q, side) })
    }
  return result
}

// Input order: two eyes, the corresponding brows, and the supporting surface.
export function eyePlate(cache, fit, camera, n, tags) {
  return strokePlate(
    cache,
    fit,
    camera,
    n,
    tags,
    { rigid: true, scoped: true },
    ({ result, allowed, removed, colors, original }) => {
      const choices = result.anchors.map((a, i) => positions(a, n, allowed, i))
      if (choices.some((side) => !side.length)) {
        result.reason = 'space'
        return
      }
      const previous = new Map(removed.map(([q]) => [q, original.color[q]]))
      for (const p of choices.flat()) previous.set(p.y * n + p.x, original.color[p.y * n + p.x])
      Object.assign(result, { choices, previous, removed, colors })
    },
  )
}

const nearest = (v) => Math.sign(v) * Math.round(Math.abs(v)) || 0
export function eyeVector([a, b]) {
  return [nearest(b.x - a.x), nearest(b.y - a.y)]
}

function coupled({ anchors, choices: [left, right] }) {
  const [dx, dy] = eyeVector(anchors),
    [a, b] = anchors
  const choices = []
  for (const p of left) {
    const q = right.find((c) => c.x === p.x + dx && c.y === p.y + dy)
    if (q) choices.push({ x: p.x, y: p.y, cost: p.cost + q.cost, pair: [p, q] })
  }
  return { x: (a.x + b.x - dx) / 2, y: (a.y + b.y - dy) / 2, choices }
}

// Solve a single uninterrupted run. A failed pose cannot shorten it.
export function solveEyes(rows, joint) {
  if (!rows.length || rows.some((r) => !r.choices)) return
  let path
  if (joint) {
    const solution = fixedPhase(rows.map(coupled))
    if (!solution) return
    path = solution.path.map((p) => p.pair)
  } else {
    const sides = [0, 1].map((i) => fixedPhase(rows.map((r) => ({ ...r.anchors[i], choices: r.choices[i] }))))
    if (sides.some((s) => !s)) return
    path = rows.map((_, t) => sides.map((s) => s.path[t]))
  }
  if (path.some(([a, b]) => Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) < 2)) return
  return path
}

function draw({ removed, previous, colors }, points, n) {
  const patch = new Map(removed)
  const cells = points.map((p) => p.y * n + p.x)
  cells.forEach((q, i) => patch.set(q, colors[i]))
  return {
    cells,
    moved: cells.filter((_, i) => !points[i].local),
    edits: [...patch].filter(([q, v]) => previous.get(q) !== v),
  }
}

export function composeEyes(samples, n) {
  const rows = samples.map(({ anchors, visible, reason, change }) => ({ anchors, visible, reason, change }))
  for (const { start, end, complete } of visibleRuns(samples, (r) => r.choices)) {
    const run = samples.slice(start, end)
    const joint = complete && solveEyes(run, true)
    const separate = complete && solveEyes(run, false)
    for (const [i, s] of run.entries()) {
      const r = rows[start + i]
      r.run = [start + 1, end]
      if (joint) r.joint = draw(s, joint[i], n)
      if (separate) r.separate = draw(s, separate[i], n)
    }
  }
  return rows
}
