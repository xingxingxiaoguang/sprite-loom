// Fixed-size, two-point study for solid, rigid ink only.
import { strokePlate, visibleRuns } from './model-strokes.js'
import { fixedPhase } from './stroke-phase.js'

function positions(anchor, n, allowed, side, fixed) {
  const result = []
  for (let y = Math.floor(anchor.y) - 2; y <= Math.floor(anchor.y) + 2; y++)
    for (let x = Math.floor(anchor.x) - 2; x <= Math.floor(anchor.x) + 2; x++) {
      if (x < 0 || x >= n || y < 0 || y >= n) continue
      const q = y * n + x
      const cost = (x + 0.5 - anchor.x) ** 2 + (y + 0.5 - anchor.y) ** 2
      if (cost > 1.5 ** 2) continue
      if (fixed !== undefined) {
        if (q === fixed) result.push({ x, y, cost, local: true, keep: true })
      } else if (allowed(q)) result.push({ x, y, cost, local: allowed(q, side) })
    }
  return result
}

// Input order: two eyes, optional erasable brows, and the supporting surface.
export function eyePlate(cache, fit, camera, n, tags, { keepOutline = false } = {}) {
  function retain(q, { winners, present }, result, original, base) {
    const [source] = winners
    const side = tags.indexOf(source)
    const edge =
      q % n === 0 ||
      q % n === n - 1 ||
      q < n ||
      q >= n * (n - 1) ||
      [q - 1, q + 1, q - n, q + n].some((p) => original.cover[p] < 0.5)
    result.outline ??= []
    const eligible = winners.size === 1 && (side === 0 || side === 1) && present.has(source)
    const entry = {
      q,
      winners: [...winners],
      before: original.cover[q] * 16,
      after: base.cover[q] * 16,
      edge,
      eligible,
    }
    result.outline.push(entry)
    if (!eligible) return false
    result.fixed ??= []
    if (result.fixed[side] !== undefined) return false
    result.fixed[side] = q
    return true
  }
  return strokePlate(
    cache,
    fit,
    camera,
    n,
    tags,
    { rigid: true, scoped: true, retain: keepOutline ? retain : undefined },
    ({ result, allowed, removed, colors, original }) => {
      const choices = result.anchors.map((a, i) => positions(a, n, allowed, i, result.fixed?.[i]))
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

function reachablePairs(row) {
  if (!row.choices) return []
  const { x, y, choices } = coupled(row)
  return choices.filter(
    ({ x: u, y: v, pair: [a, b] }) =>
      Math.abs(u + 0.5 - x) < 1 &&
      Math.abs(v + 0.5 - y) < 1 &&
      Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) >= 2,
  )
}

// A pair must be reachable with some allowed rounding offset in this pose.
// Keep only the best prefix for each endpoint. An edge depends solely on
// the two adjacent poses, so a more expensive prefix cannot win later.
export function followEyes(
  rows,
  { positionFirst = false, center = false, candidates = reachablePairs } = {},
) {
  const compare = positionFirst
    ? (a, b) => a.cost - b.cost || a.travel - b.travel
    : (a, b) => a.travel - b.travel || a.cost - b.cost
  if (!rows.length || rows.some((r) => !r.choices)) return
  let states = []
  for (const [t, row] of rows.entries()) {
    const next = []
    for (const p of candidates(row)) {
      if (!t) {
        next.push({ pair: p.pair, travel: 0, cost: p.cost })
        continue
      }
      let best
      for (const prev of states) {
        const travel = prev.travel + step(prev.pair, p.pair, rows[t - 1].anchors, row.anchors, center)
        if (!Number.isFinite(travel)) continue
        const cost = prev.cost + p.cost
        const candidate = { pair: p.pair, travel, cost, prev }
        if (!best || compare(candidate, best) < 0) best = candidate
      }
      if (best) next.push(best)
    }
    if (!next.length) return
    states = next
  }
  const path = []
  let current = states.sort(compare)[0]
  while (current) {
    path.push(current.pair)
    current = current.prev
  }
  return path.reverse()
}

function step(previous, current, a, b, center = false) {
  if (center && !centerStep(previous, current, a, b)) return Infinity
  let travel = 0
  for (const side of [0, 1])
    for (const axis of ['x', 'y']) {
      const delta = b[side][axis] - a[side][axis]
      const shift = current[side][axis] - previous[side][axis]
      if (!center && shift !== Math.floor(delta) && shift !== Math.ceil(delta)) return Infinity
      travel += Math.abs(shift)
    }
  return travel
}

// A spacing change can move the midpoint by a half cell. Check the
// direction as well as the residual to prevent a step against the model.
function centerStep(previous, current, a, b) {
  for (const axis of ['x', 'y']) {
    const midpoint = (points) => (points[0][axis] + points[1][axis]) / 2
    const delta = midpoint(b) - midpoint(a)
    const shift = midpoint(current) - midpoint(previous)
    if (Math.abs(shift - delta) >= 1 || (shift && shift * delta <= 0)) return false
  }
  return true
}

export function stepTrace(rows) {
  const pairs = rows.map((row) => reachablePairs(row).map((p) => p.pair))
  const trace = []
  for (const [t, current] of pairs.entries()) {
    function reachable(key, test) {
      const next = []
      for (const [j, pair] of current.entries()) {
        if (
          !t ||
          trace[t - 1][key].some((i) => test(pairs[t - 1][i], pair, rows[t - 1].anchors, rows[t].anchors))
        )
          next.push(j)
      }
      return next
    }
    trace.push({
      pairs: current.map(([a, b]) => [a.x, a.y, b.x, b.y]),
      each: reachable('each', (...args) => Number.isFinite(step(...args))),
      center: reachable('center', centerStep),
    })
  }
  return trace
}

// A forward prefix can dead-end. Both step tests are symmetric under
// time reversal, so intersecting the two traces gives exactly the pairs
// that lie on complete center paths. This never feeds the path ranking.
export function centerEvidence(rows) {
  const forward = stepTrace(rows)
  const backward = stepTrace(rows.toReversed()).reverse()
  const viable = forward.map((r, i) => r.center.filter((j) => backward[i].center.includes(j)))
  const pairs = rows.map((row) => reachablePairs(row).map((p) => p.pair))
  return viable.map((indices, t) => {
    const result = { viable: indices }
    if (!t) return result
    let incoming = 0,
      withinEach = 0
    for (const j of indices)
      for (const i of viable[t - 1]) {
        const a = pairs[t - 1][i],
          b = pairs[t][j],
          u = rows[t - 1].anchors,
          v = rows[t].anchors
        if (!centerStep(a, b, u, v)) continue
        incoming++
        if (Number.isFinite(step(a, b, u, v))) withinEach++
      }
    return { ...result, incoming, withinEach }
  })
}

// Diagnostics for a failed fixed phase, never an extra drawing rule.
export function motionEvidence(rows) {
  if (!rows.length || rows.some((r) => !solveEyes([r], true)) || solveEyes(rows, true)) return
  const chosen = followEyes(rows)
  if (!chosen) {
    for (let length = 2; length <= rows.length; length++)
      for (let i = 0; i <= rows.length - length; i++) {
        if (!followEyes(rows.slice(i, i + length))) return { blocked: [i, i + length - 1] }
      }
  }
  // Can any path return to both original cells? Pin only the endpoints and
  // solve again. A result here does not imply this animation should loop.
  const same = (a, b) => a.x === b.x && a.y === b.y
  const last = rows.at(-1)
  function score(path) {
    const travel = path
      .slice(1)
      .reduce((sum, pair, i) => sum + step(path[i], pair, rows[i].anchors, rows[i + 1].anchors), 0)
    const error = path.reduce((sum, [a, b]) => sum + a.cost + b.cost, 0)
    return { travel, error }
  }
  const matching = []
  for (const { pair } of coupled(rows[0]).choices) {
    const end = last.choices.map((side, i) => side.filter((p) => same(p, pair[i])))
    if (end.some((side) => !side.length)) continue
    const trial = [
      { ...rows[0], choices: pair.map((p) => [p]) },
      ...rows.slice(1, -1),
      { ...last, choices: end },
    ]
    const path = followEyes(trial)
    if (path) matching.push({ cells: pair.map((p) => [p.x, p.y]), ...score(path) })
  }
  return { chosen: score(chosen), matching }
}

// Return one irreducible conflict, not necessarily the shortest one.
// Coordinates are half-open ranges of the SAME offset, in cells.
export function phaseConflict(rows) {
  if (!rows.length || rows.some((r) => !solveEyes([r], true)) || solveEyes(rows, true)) return
  let indices = rows.map((_, i) => i)
  for (let i = rows.length - 1; i >= 0; i--) {
    const test = indices.filter((j) => j !== i)
    if (
      test.length &&
      !solveEyes(
        test.map((j) => rows[j]),
        true,
      )
    )
      indices = test
  }
  const range = (v, p) => [Math.max(-0.5, p - v), Math.min(0.5, p + 1 - v)]
  return indices.map((i) => {
    const { x, y, choices } = coupled(rows[i])
    const boxes = choices
      .map((p) => [range(x, p.x), range(y, p.y)])
      .filter((pair) => pair.every(([lo, hi]) => lo < hi))
    return { i, boxes }
  })
}

export function drawPair({ removed, previous, colors }, points, n) {
  const patch = new Map(removed)
  const cells = points.map((p) => p.y * n + p.x)
  cells.forEach((q, i) => {
    if (!points[i].keep) patch.set(q, colors[i])
  })
  return {
    cells,
    moved: cells.filter((_, i) => !points[i].local),
    edits: [...patch].filter(([q, v]) => previous.get(q) !== v),
  }
}

export function composeEyes(
  samples,
  n,
  { follow = false, positionFirst = false, centerFallback = false } = {},
) {
  const rows = samples.map(({ anchors, visible, reason, change }) => ({ anchors, visible, reason, change }))
  for (const { start, end, complete } of visibleRuns(samples, (r) => r.choices)) {
    const run = samples.slice(start, end)
    let joint = complete && solveEyes(run, true)
    if (complete && follow && !joint) {
      joint = followEyes(run, { positionFirst })
      if (!joint && centerFallback) joint = followEyes(run, { positionFirst, center: true })
    }
    const separate = complete && solveEyes(run, false)
    for (const [i, s] of run.entries()) {
      const r = rows[start + i]
      r.run = [start + 1, end]
      if (joint) r.joint = drawPair(s, joint[i], n)
      if (separate) r.separate = drawPair(s, separate[i], n)
    }
  }
  return rows
}
