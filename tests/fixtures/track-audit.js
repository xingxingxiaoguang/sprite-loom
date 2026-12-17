import { neighbor } from '../../src/timing.js'
import { followStroke } from './outline-track.js'

// Orthographic projection preserves affine parameters within a face.
// Split at every grid crossing in all three poses. On each open interval
// the three cell indices are constant, so a midpoint gives its full vote.
export function auditTracks(frames, tracks, n, loop, extra = [], dx = 0, dy = 0, inspect) {
  const keys = ['base', 'bridge', 'local', 'tracked', ...extra]
  const totals = { triples: 0, length: 0 }
  for (const k of keys) totals[k] = { missing: 0, turns: 0, newTurns: 0 }
  for (const { track } of tracks) {
    const poses = frames.map((f) => {
      const { points } = followStroke(f.surface(), track)
      return dx || dy ? points?.map(([x, y]) => [x + dx, y + dy]) : points
    })
    for (let t = 0; t < frames.length; t++) {
      const ids = [neighbor(t, -1, frames.length, loop), t, neighbor(t, 1, frames.length, loop)]
      const lines = ids.map((i) => poses[i])
      if (!lines.every(Boolean)) continue
      totals.triples++
      for (let j = 1; j < lines[1].length; j++) {
        const cuts = [0, 1]
        for (const line of lines)
          for (const axis of [0, 1]) {
            const a = line[j - 1][axis],
              b = line[j][axis]
            for (let k = Math.floor(Math.min(a, b)) + 1; k < Math.max(a, b); k++) cuts.push((k - a) / (b - a))
          }
        cuts.sort((a, b) => a - b)
        const a = lines[1][j - 1],
          b = lines[1][j]
        const length = Math.hypot(b[0] - a[0], b[1] - a[1])
        for (let h = 1; h < cuts.length; h++) {
          const size = length * (cuts[h] - cuts[h - 1])
          if (size < 1e-10) continue
          const u = (cuts[h] + cuts[h - 1]) / 2
          const cells = lines.map((line) => {
            const p = line[j - 1],
              q = line[j]
            return n * Math.floor(p[1] + u * (q[1] - p[1])) + Math.floor(p[0] + u * (q[0] - p[0]))
          })
          inspect?.(ids, cells)
          totals.length += size
          let previous = false
          for (const key of keys) {
            const [left, mid, right] = ids.map((i, k) => frames[i][key][cells[k]])
            const turn = left === right && left !== mid
            if (key === 'base') previous = turn
            if (!mid) totals[key].missing += size
            if (turn) {
              totals[key].turns += size
              if (!previous) totals[key].newTurns += size
            }
          }
        }
      }
    }
  }
  return totals
}
