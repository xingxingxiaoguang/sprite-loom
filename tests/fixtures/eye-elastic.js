// Study only. All rows already have the same visibility and surface permissions as C.
import { eyeVector, followEyes, drawPair } from './eye-pairs.js'
import { visibleRuns } from './model-strokes.js'

const perPose = ['width', 'tilt', 'both']
export const variants = [...perPose, 'shared']

// Removing a constraint is diagnostic only. For the actual paths a component
// must equal floor(u + d) - floor(u) for some common grid offset u.
export function pairOptions(row) {
  if (!row.choices) return
  const [left, right] = row.choices
  const [a, b] = row.anchors
  const [dx, dy] = eyeVector(row.anchors)
  const audit = {
    total: left.length * right.length,
    exact: 0,
    noX: 0,
    noY: 0,
    noGap: 0,
    noCenter: 0,
    free: 0,
  }
  const options = { width: [], tilt: [], both: [] }
  for (const p of left)
    for (const q of right) {
      const x = q.x - p.x,
        y = q.y - p.y
      const center = Math.abs(p.x + q.x + 1 - (a.x + b.x)) < 2 && Math.abs(p.y + q.y + 1 - (a.y + b.y)) < 2
      const gap = Math.max(Math.abs(x), Math.abs(y)) >= 2
      if (x === dx && y === dy) {
        if (center) audit.noGap++
        if (gap) audit.noCenter++
        if (gap && center) audit.exact++
      }
      if (!center || !gap) continue
      audit.free++
      if (y === dy) audit.noX++
      if (x === dx) audit.noY++
      if (Math.abs(x - (b.x - a.x)) >= 1 || Math.abs(y - (b.y - a.y)) >= 1) continue
      const option = { pair: [p, q], cost: p.cost + q.cost, bias: [x - dx, y - dy] }
      if (y === dy) options.width.push(option)
      if (x === dx) options.tilt.push(option)
      options.both.push(option)
    }
  for (const key of perPose) audit[key] = options[key].length
  return { audit, options }
}

// The first pose contains every bias that could persist to the end. Do
// not merge prefixes with different biases merely because the eyes moved.
function sharedPath(run, center) {
  const biases = new Map(run[0].options.both.map(({ bias }) => [bias.join(','), bias]))
  const solutions = []
  for (const [x, y] of biases.values()) {
    const candidates = (r) => r.options.both.filter(({ bias }) => bias[0] === x && bias[1] === y)
    const path = followEyes(run, { positionFirst: true, center, candidates })
    if (!path) continue
    let error = 0,
      cost = 0,
      travel = 0
    for (const [i, pair] of path.entries()) {
      const [a, b] = run[i].anchors
      const [p, q] = pair
      error += (q.x - p.x - (b.x - a.x)) ** 2 + (q.y - p.y - (b.y - a.y)) ** 2
      cost += p.cost + q.cost
      if (i)
        for (const [j, u] of pair.entries()) {
          const v = path[i - 1][j]
          travel += Math.abs(u.x - v.x) + Math.abs(u.y - v.y)
        }
    }
    solutions.push({ path, error, cost, travel })
  }
  return solutions.sort((a, b) => a.error - b.error || a.cost - b.cost || a.travel - b.travel)[0]?.path
}

export function comparePairs(samples, rows, n) {
  const poses = samples.map((r, t) => {
    const result = pairOptions(r)
    if (result) rows[t].audit = result.audit
    return { ...r, options: result?.options }
  })
  for (const { start, end, complete } of visibleRuns(poses, (r) => r.choices)) {
    if (!complete) continue
    const run = poses.slice(start, end)
    for (const key of variants) {
      if (rows[start].center) {
        for (let t = start; t < end; t++) rows[t][key] = rows[t].center
        continue
      }
      const candidates = (r) => r.options[key]
      const solve = (center) =>
        key === 'shared'
          ? sharedPath(run, center)
          : followEyes(run, { positionFirst: true, center, candidates })
      const each = solve(false)
      const path = each ?? solve(true)
      if (!path) continue
      for (const [i, pair] of path.entries()) {
        const row = rows[start + i]
        row[key] = drawPair(run[i], pair, n)
        row[key].via = each ? 'each' : 'center'
      }
    }
  }
}

export function sharedBias({ shared, target }, n) {
  const [p, q] = shared.cells
  return [(q % n) - (p % n) - target[0], Math.floor(q / n) - Math.floor(p / n) - target[1]]
}

// Replay only the selected relation and step rule. Count touches on
// complete paths, never feed brow positions into the original ranking.
export function gapEvidence(run, bias, center, touches) {
  const poses = run.map((r, i) => {
    const options = pairOptions(r)
      .options.both.filter((c) => c.bias[0] === bias[0] && c.bias[1] === bias[1])
      .map(({ pair }) => ({ pair, cost: Number(touches(pair, i)) }))
    return { ...r, options }
  })
  const candidates = (r) => r.options
  const path = followEyes(poses, { positionFirst: true, center, candidates })
  if (!path) throw new Error('Selected eye relation is unreachable')
  const blocked = poses.flatMap((r, i) => (r.options.every((p) => p.cost) ? [i] : []))
  const minimum = path.filter(touches).length
  return { blocked, minimum }
}
