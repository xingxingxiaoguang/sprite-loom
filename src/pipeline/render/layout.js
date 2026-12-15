import { colorDistance } from './resolve.js'
import { hex } from './votes.js'

// Only cells with a current visible tap and a known foreground winner
// enter the layout. A permission covers every exact contributor or none.
export function eligibleCells(source, over) {
  if (source.status) return []
  return source.cells.filter(
    (c) =>
      (!over || c.receiver.every((key) => over.includes(key))) &&
      c.backing > source.total &&
      colorDistance(c.value, c.before) >= 48,
  )
}

export function strongestCell(cells) {
  // On equal support keep the first cell in raster order.
  let best
  for (const cell of cells) if (!best || cell.hits > best.hits) best = cell
  return best
}

export function minimumWeight({ visible, hits }) {
  // Require a strict majority against all other visible taps.
  return Math.max(2, Math.floor(visible / hits))
}

export function adjacent(a, b, n) {
  return Math.abs((a % n) - (b % n)) <= 1 && Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1
}

// Replayable with another subset or weights. No depth buffer, animation,
// pixel writes or configuration from a particular model belong here.
export function planLayout({ n, sources }, pins) {
  const changes = [],
    used = new Set()
  const status = pins.map(({ detail, over, weight }, index) => {
    const source = sources.get(detail)
    if (!source) throw Error('未采集该细节的布局信息')
    if (!Array.isArray(over) || !Number.isInteger(weight) || weight < 1 || weight > 64)
      throw Error('布局复放需要明确的允许来源和 1 到 64 的整数权重')
    if (source.kept) for (const q of source.kept) used.add(q)
    if (source.status) return source.status
    const cell = strongestCell(eligibleCells(source, over))
    if (!cell) return 'blocked'
    const minimum = minimumWeight(cell)
    if (weight < minimum) return 'weight'
    changes.push({ index, cell, detail, minimum, total: source.total, score: cell.hits * weight })
    return 'candidate'
  })
  changes.sort(
    (a, b) =>
      b.score - a.score ||
      b.total - a.total ||
      b.cell.hits - a.cell.hits ||
      a.cell.q - b.cell.q ||
      (a.detail < b.detail ? -1 : 1),
  )
  const marks = []
  for (const change of changes) {
    const {
      index,
      cell: { q },
    } = change
    let conflict = false
    for (const k of used)
      if (adjacent(k, q, n)) {
        conflict = true
        break
      }
    status[index] = conflict ? 'conflict' : 'changed'
    if (conflict) continue
    used.add(q)
    marks.push(change)
  }
  return { status, marks }
}

// Fork only the color plane, and only when a mark is actually placed.
export function applyLayout(original, frame, pins) {
  const { n } = frame
  if (original.length !== n * n) throw Error('布局与画幅不匹配')
  const { status, marks } = planLayout(frame, pins)
  const color = marks.length ? original.slice() : original
  const edits = marks.map(({ cell, detail, minimum }) => {
    const { q, before, value, hits, visible } = cell
    if (original[q] !== before) throw Error('布局候选的原色已改变')
    color[q] = value
    return {
      x: q % n,
      y: Math.floor(q / n),
      before: hex(before),
      after: hex(value),
      detail,
      minimum,
      hits,
      visible,
    }
  })
  return { color, details: { status, changed: edits.length, edits } }
}
