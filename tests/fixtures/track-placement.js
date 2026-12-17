import { surfaceRules, turnsOnSurface } from './surface-rules.js'
import { topology } from './outline-metrics.js'
import { sameBackground, staysInside } from './outline-path.js'
import { bindStroke, followStroke } from './outline-track.js'

// Take one cell per column (or row), with actual endpoints included.
// A fold, a skipped neighbor or a missing visible vote cancels the line.
export function footprint(points, n) {
  const [x, y] = points[0],
    [u, v] = points.at(-1)
  const axis = Math.abs(Math.floor(u) - Math.floor(x)) >= Math.abs(Math.floor(v) - Math.floor(y)) ? 0 : 1
  const start = Math.floor(points[0][axis]),
    end = Math.floor(points.at(-1)[axis])
  const step = Math.sign(end - start)
  if (!step) return
  const cell = ([a, b]) => Math.floor(a) + n * Math.floor(b)
  const cells = [cell(points[0])]
  let j = 1
  for (let k = 1; k < points.length; k++) if (step * (points[k][axis] - points[k - 1][axis]) <= 0) return
  for (let col = start + step; col !== end; col += step) {
    while (step * (points[j][axis] - col - 0.5) < 0) j++
    const a = points[j - 1],
      b = points[j]
    const t = (col + 0.5 - a[axis]) / (b[axis] - a[axis])
    cells.push(cell([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]))
  }
  cells.push(cell(points.at(-1)))
  if (
    cells.some(
      (q, k) =>
        (k && Math.abs((q % n) - (cells[k - 1] % n)) > 1) ||
        (k && Math.abs(Math.floor(q / n) - Math.floor(cells[k - 1] / n)) > 1),
    )
  )
    return
  return cells
}

function place(frame, points, n) {
  const { base, cover, areas, segments } = frame
  for (let j = 0; j < points.length; j++) {
    const [x, y] = points[j]
    if (x < 0 || y < 0 || x >= n || y >= n) return
    if (j && !staysInside({ x, y }, { x: points[j - 1][0], y: points[j - 1][1] }, segments)) return
  }
  const path = footprint(points, n)
  if (!path?.some((q) => base[q])) return
  const cells = path.filter((q) => !base[q])
  if (!cells.length || cells.some((q) => !cover[q] || areas[q] <= 0)) return
  return { cells, points, tip: !base[path[0]] || !base[path.at(-1)] }
}

// Retain the unedited option. A stroke may extend one component or
// connect two. Adding a new island or joining a third one is forbidden.
function choices(f, n, lines) {
  const labels = new Int32Array(n * n)
  const shape = topology(f.base, n, labels)
  const all = new Map([['', { base: f.base, mask: f.base, added: [], joins: 0, cost: 0, lines: [] }]])
  for (const line of lines) {
    for (const prev of [...all.values()]) {
      if (line.cells.some((q) => prev.mask[q])) continue
      const added = [...prev.added, ...line.cells].sort((a, b) => a - b)
      const key = added.join(',')
      if (all.has(key)) continue
      const mask = prev.mask.slice()
      for (const q of line.cells) mask[q] = 1
      const next = new Int32Array(n * n)
      const { parts, holes } = topology(mask, n, next)
      const joins = shape.parts - parts
      if (
        joins < prev.joins ||
        joins > prev.joins + 1 ||
        holes !== shape.holes ||
        !sameBackground(labels, next)
      )
        continue
      const cost = added.reduce((s, q) => s + 1 - 2 * f.areas[q], 0)
      all.set(key, { base: f.base, mask, added, joins, cost, lines: [...prev.lines, line] })
    }
  }
  return [...all.values()]
}

function safe(a, b, c, rules) {
  for (const row of [a, b, c])
    for (const q of row.added) {
      if (
        a.mask[q] === c.mask[q] &&
        b.mask[q] !== a.mask[q] &&
        (a.base[q] === b.base[q] || b.base[q] === c.base[q])
      )
        return false
    }
  if (rules) for (const rule of rules) if (turnsOnSurface(a.mask, b.mask, c.mask, rule)) return false
  return true
}
const better = (a, b) => !b || a.joins > b.joins || (a.joins === b.joins && a.cost < b.cost)

// A pair of neighboring poses is sufficient state for a three-frame
// constraint. For loops keep both starting poses fixed through closure.
export function schedule(options, loop, rules) {
  const n = options.length
  if (n === 1) return [options[0].reduce((a, b) => (better(b, a) ? b : a))]
  let start = 0
  if (loop)
    for (let i = 1; i < n; i++)
      if (
        options[i].length * options[(i + 1) % n].length <
        options[start].length * options[(start + 1) % n].length
      )
        start = i
  const rows = options.slice(start).concat(options.slice(0, start))
  // Index each adjacent pair by left * rightCount + right. Reuse legal
  // transitions across loop starts and reconstruct the path only once.
  const transitions = rows.map(() => [])
  const remaining = new Int32Array(n + 1)
  for (let i = n - 1; i >= 0; i--) remaining[i] = remaining[i + 1] + Math.max(...rows[i].map((c) => c.joins))
  let best
  for (const [i, first] of rows[0].entries())
    for (const [j, second] of rows[1].entries()) {
      let states = [
        { pair: i * rows[1].length + j, joins: first.joins + second.joins, cost: first.cost + second.cost },
      ]
      for (let t = 2; t < n && states.length; t++) {
        const left = rows[t - 2],
          middle = rows[t - 1],
          right = rows[t]
        const next = [],
          index = []
        for (const state of states) {
          if (best && state.joins + remaining[t] < best.joins) continue
          const k = state.pair % middle.length
          let allowed = transitions[t][state.pair]
          if (!allowed) {
            const a = left[Math.floor(state.pair / middle.length)]
            allowed = transitions[t][state.pair] = []
            for (let m = 0; m < right.length; m++)
              if (safe(a, middle[k], right[m], rules?.[(t - 1 + start) % n])) allowed.push(m)
          }
          for (const m of allowed) {
            const pair = k * right.length + m
            const joins = state.joins + right[m].joins,
              cost = state.cost + right[m].cost
            const prev = index[pair]
            if (!prev) {
              index[pair] = { pair, joins, cost, prev: state }
              next.push(index[pair])
            } else if (joins > prev.joins || (joins === prev.joins && cost < prev.cost)) {
              prev.prev = state
              prev.joins = joins
              prev.cost = cost
            }
          }
        }
        states = next
      }
      for (const state of states) {
        if (!better(state, best)) continue
        const a = rows[n - 2][Math.floor(state.pair / rows[n - 1].length)],
          b = rows[n - 1][state.pair % rows[n - 1].length]
        if (
          loop &&
          (!safe(a, b, first, rules?.[(start + n - 1) % n]) || !safe(b, first, second, rules?.[start]))
        )
          continue
        best = state
      }
    }
  const path = []
  for (let t = n - 1; t > 0; t--) {
    path[t] = rows[t][best.pair % rows[t].length]
    if (t === 1) path[0] = rows[0][Math.floor(best.pair / rows[1].length)]
    best = best.prev
  }
  return path.slice(n - start).concat(path.slice(0, n - start))
}

export function compareTracks(frames, n, loop, dx = 0, dy = 0, { fixed, dual = false } = {}) {
  const counts = { proposed: 0, bound: 0, visible: 0 }
  const tracks = []
  function fail(key) {
    counts[key] = (counts[key] ?? 0) + 1
  }
  if (fixed) tracks.push(...fixed.tracks)
  else
    for (const [t, f] of frames.entries())
      for (const l of f.bridges) {
        counts.proposed++
        const track = bindStroke(
          f.surface(),
          l.line.map((x, i) => x - (i % 2 ? dy : dx)),
        )
        if (!track.pieces) {
          fail('source_' + track.reason)
          continue
        }
        tracks.push({ t, track })
        counts.bound++
      }
  const local = [],
    tracked = [],
    replay = []
  for (const [t, f] of frames.entries()) {
    const lines = new Map(),
      available = new Map()
    for (const [id, { t: origin, track }] of tracks.entries()) {
      const { reason, points } = followStroke(f.surface(), track)
      if (!points) {
        fail('target_' + reason)
        continue
      }
      counts.visible++
      const line = place(
        f,
        points.map(([x, y]) => [x + dx, y + dy]),
        n,
      )
      if (!line) continue
      const key = line.cells
        .slice()
        .sort((a, b) => a - b)
        .join(',')
      available.set(id, { ...line, origin, id })
      if (!lines.has(key) || origin === t) lines.set(key, available.get(id))
    }
    if (fixed) {
      const requested = fixed.tracked[t].lines.map((l) => available.get(l.id)).filter(Boolean)
      const candidates = choices(f, n, requested)
      replay.push(candidates.reduce((a, b) => (b.lines.length > a.lines.length ? b : a)))
    }
    const options = choices(
      f,
      n,
      [...lines.values()].sort((a, b) => Number(b.origin === t) - Number(a.origin === t)),
    )
    local.push(options.filter((s) => s.lines.every((l) => l.origin === t)))
    tracked.push(options)
  }
  const result = { counts, tracks, replay, local: schedule(local, loop), tracked: schedule(tracked, loop) }
  if (dual) {
    const rules = surfaceRules(frames, tracks, n, loop, dx, dy)
    result.domain = tracked.map((row) => new Set(row.flatMap((choice) => choice.added)))
    result.rules = rules
    result.restricted = schedule(local, loop, rules)
    result.dual = schedule(tracked, loop, rules)
  }
  return result
}
