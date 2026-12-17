import { neighbor } from '../../src/timing.js'
import { topology } from './outline-metrics.js'
import { preservesShape } from './track-extension.js'
import { turnsOnSurface } from './surface-rules.js'

// Merge only complete additive witnesses. Even disjoint edits can create
// a 101 across a loop boundary or on a moving surface.
function compatible(masks, frames, rules, loop, changed) {
  const turn = (a, b, c, q) => a[q] === c[q] && a[q] !== b[q]
  for (let t = 0; t < frames.length; t++) {
    const a = neighbor(t, -1, frames.length, loop),
      c = neighbor(t, 1, frames.length, loop)
    if (a === null || c === null) continue
    for (const q of changed) {
      if (turn(masks[a], masks[t], masks[c], q) && !turn(frames[a].base, frames[t].base, frames[c].base, q))
        return false
    }
    for (const rule of rules[t]) if (turnsOnSurface(masks[a], masks[t], masks[c], rule)) return false
  }
  return true
}

export function compose(frames, original, rules, omitted, n, loop) {
  const size = n * n
  function shape(mask) {
    const labels = new Int32Array(size)
    return { counts: topology(mask, n, labels), labels }
  }
  const base = frames.map((f) => shape(f.base))
  const masks = original.map((c) => c.mask.slice())
  const current = masks.map(shape)
  const selected = []
  const candidates = omitted
    .filter((r) => r.support.status === 'possible')
    .sort((a, b) => a.support.added.length - b.support.added.length)
  for (const { support, t, cells } of candidates) {
    const additions = support.added.filter((k) => !masks[Math.floor(k / size)][k % size])
    if (!additions.length || cells.every((q) => masks[t][q])) continue
    const changes = new Map()
    for (const k of support.added) {
      const i = Math.floor(k / size),
        q = k % size
      if (!changes.has(i)) changes.set(i, frames[i].base.slice())
      changes.get(i)[q] = 1
    }
    const next = masks.slice(),
      updates = new Map()
    let joins = 0
    for (const [i, alone] of changes) {
      const old = base[i],
        solo = shape(alone)
      if (!preservesShape(old.counts, solo.counts, old.labels, solo.labels)) break
      next[i] = masks[i].map((v, q) => v || alone[q])
      const after = shape(next[i]),
        before = current[i]
      if (!preservesShape(before.counts, after.counts, before.labels, after.labels)) break
      joins += before.counts.parts - after.counts.parts
      updates.set(i, after)
    }
    if (updates.size !== changes.size || !joins) continue
    if (!compatible(next, frames, rules, loop, new Set(additions.map((k) => k % size)))) continue
    for (const [i, after] of updates) {
      masks[i] = next[i]
      current[i] = after
    }
    selected.push({ t, cells, additions, joins })
  }
  return { selected, masks }
}
