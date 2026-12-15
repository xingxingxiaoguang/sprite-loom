// Research only. The normal CLI does not accept paired pins.
import { observeDetails } from '../../src/pipeline/render/details.js'
import { applyLayout } from '../../src/pipeline/render/layout.js'

function support(dense, n, d, id) {
  const hits = new Map()
  const width = n * d
  for (let k = 0; k < dense.faces.length; k++) {
    if (!dense.faces[k] || dense.tags[k] !== id) continue
    const q = Math.floor(k / (width * d)) * n + Math.floor((k % width) / d)
    hits.set(q, (hits.get(q) ?? 0) + 1)
  }
  return hits
}

// Replay a single existing pin on the same observations. A shared cell keeps
// its color and geometry but cannot satisfy the primary stroke by itself.
export function pairTrial(n, primitive, pin, secondary) {
  const { detail, over } = pin
  if (detail === secondary || over.includes(detail) || over.includes(secondary))
    throw Error('两笔与承接来源不能重叠')
  const collect = observeDetails(n, 4, primitive, [detail, secondary])
  return ({ automatic, grid, refined, details }, dense) => {
    const read = (sample) => collect(sample, grid, refined, details, dense)
    const frame = read(automatic)
    const first = frame.sources.get(detail).kept ?? []
    const second = frame.sources.get(secondary).kept ?? []
    const weighted = applyLayout(automatic.color, frame, [pin])
    const independent = first.some((q) => !second.includes(q)) || weighted.details.changed > 0
    const result = { first, second, independent, weighted, priority: weighted }
    if (!first.length || independent) return { ...result, reason: 'ordinary' }

    // Exclude the occupied cells from the trial's winner set only. The
    // original depth-tested samples still determine area, support and color.
    const face = automatic.face.slice()
    for (const q of first) face[q] = 0
    const trial = read({ ...automatic, face })
    const priority = applyLayout(automatic.color, trial, [pin])
    const [edit] = priority.details.edits
    if (!edit) return { ...result, reason: priority.details.status[0] }
    const hits = support(dense, n, frame.density, detail)
    if (first.some((q) => (hits.get(q) ?? 0) >= edit.hits) || Math.max(...hits.values()) > edit.hits)
      return { ...result, reason: 'weak' }
    return { ...result, priority, reason: 'added' }
  }
}

// Accept a complete interval only between two distinct independent anchors.
// No borrowing of positions or colors, and no filling across a rejected pose.
export function bridgeChoices(frames, loop) {
  const anchors = frames.flatMap((f, t) => (f.independent ? [t] : []))
  const keep = frames.map(() => false)
  if (anchors.length < 2) return keep
  const n = frames.length
  if (loop) anchors.push(anchors[0] + n)
  for (let i = 1; i < anchors.length; i++) {
    const gap = []
    for (let t = anchors[i - 1] + 1; t < anchors[i]; t++) gap.push(t % n)
    if (gap.every((t) => frames[t].reason === 'added')) for (const t of gap) keep[t] = true
  }
  return keep
}
