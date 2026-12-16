import { neighbor } from '../../src/timing.js'

// Complementary adjacency avoids simultaneously connecting the two
// diagonals in a checkerboard. Outside the frame is a common background.
export function topology(mask, n, labels, singles) {
  const seen = new Uint8Array(mask.length),
    queue = new Int32Array(mask.length)
  let parts = 0,
    dots = 0,
    holes = 0
  for (let start = 0; start < mask.length; start++) {
    if (seen[start]) continue
    const fill = !!mask[start]
    let count = 0,
      border = false
    const push = (q) => {
      if (!seen[q] && !!mask[q] === fill) {
        seen[q] = 1
        queue[count++] = q
      }
    }
    push(start)
    for (let i = 0; i < count; i++) {
      const q = queue[i],
        x = q % n,
        y = Math.floor(q / n)
      if (!x || !y || x === n - 1 || y === n - 1) border = true
      if (x) push(q - 1)
      if (x < n - 1) push(q + 1)
      for (const k of [q - n, q + n])
        if (k >= 0 && k < mask.length) {
          push(k)
          if (fill && x) push(k - 1)
          if (fill && x < n - 1) push(k + 1)
        }
    }
    if (labels) for (let j = 0; j < count; j++) labels[queue[j]] = fill ? parts + 1 : border ? -1 : -holes - 2
    if (fill) {
      parts++
      if (count === 1) {
        dots++
        singles?.push(start)
      }
    } else if (!border) holes++
  }
  return { parts, dots, holes }
}
export function maskStats(frames, key, n, loop, examples) {
  const totals = {
    pixels: 0,
    added: 0,
    removed: 0,
    frames: 0,
    error: 0,
    steps: 0,
    flips: 0,
    newFlips: 0,
    parts: 0,
    dots: 0,
    holes: 0,
    phase: 0,
    phaseNew: 0,
  }
  const changes = []
  for (const [t, f] of frames.entries()) {
    const mask = f[key],
      before = frames[neighbor(t, -1, frames.length, loop)],
      after = frames[neighbor(t, 1, frames.length, loop)]
    const shape = topology(mask, n, null, examples?.[t].singles)
    for (const field of ['parts', 'dots', 'holes']) totals[field] += shape[field]
    const { parts, dots, holes } = topology(f.base, n)
    if (parts !== shape.parts || dots !== shape.dots || holes !== shape.holes)
      changes.push({ t: t + 1, before: { parts, dots, holes }, after: shape })
    if (f.edits[key]?.length) totals.frames++
    for (let q = 0; q < n * n; q++) {
      if (mask[q]) totals.pixels++
      if (mask[q] && !f.base[q]) totals.added++
      if (!mask[q] && f.base[q]) totals.removed++
      totals.error += mask[q] ? 1 - f.areas[q] : f.areas[q]
      if (before && before[key][q] !== mask[q]) {
        totals.steps++
        if (after && after[key][q] === before[key][q]) {
          totals.flips++
          if (before.base[q] === f.base[q] || after.base[q] === f.base[q]) {
            totals.newFlips++
            examples?.[t].turns.push({
              q,
              samples: [before, f, after].map((g) => ({
                area: g.areas[q],
                base: g.base[q],
                fill: g[key][q],
              })),
            })
          }
        }
      }
      for (const shift of f.shifts)
        if (shift[key][q] !== mask[q]) {
          totals.phase++
          if (shift.base[q] === f.base[q]) totals.phaseNew++
        }
    }
  }
  return { ...totals, changes }
}
