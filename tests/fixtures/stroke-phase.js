// For one axis, floor(position + offset) changes at most once per frame
// within a one-pixel interval. The midpoint maximizes slack in each bin.
function phases(positions) {
  const cuts = new Set([-0.5, 0.5])
  for (const v of positions) cuts.add(Math.round(v) - v)
  const edges = [...cuts].sort((a, b) => a - b)
  return edges.slice(1).map((hi, i) => {
    const lo = edges[i]
    return { offset: (lo + hi) / 2, margin: (hi - lo) / 2 }
  })
}

// One fixed rounding rule for one uninterrupted run. Each frame supplies
// its own finite set of legal choices, including cost and drawing payload.
export function fixedPhase(frames) {
  if (!frames.length || frames.some((f) => !f.choices.length)) return
  const xs = phases(frames.map((f) => f.x))
  const ys = phases(frames.map((f) => f.y))
  let best
  for (const x of xs) {
    for (const y of ys) {
      const margin = Math.min(x.margin, y.margin)
      if (best && margin < best.margin) continue
      const path = []
      let cost = 0
      for (const f of frames) {
        const u = Math.floor(f.x + x.offset)
        const v = Math.floor(f.y + y.offset)
        const pick = f.choices.find((c) => c.x === u && c.y === v)
        if (!pick) break
        cost += pick.cost
        path.push(pick)
      }
      if (path.length !== frames.length || (best && margin === best.margin && cost >= best.cost)) continue
      best = { offset: [x.offset, y.offset], margin, cost, path }
    }
  }
  return best
}

// The two ink cells flank the rounded anchor by one row on either side.
export function pairPhase(rows, n) {
  return fixedPhase(
    rows.map(({ anchors: [a, b], options }) => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      choices: (options ?? []).map((mark) => ({
        x: mark.cells[0] % n,
        y: Math.floor(mark.cells[0] / n) + 1,
        cost: mark.cost,
        mark,
      })),
    })),
  )
}
