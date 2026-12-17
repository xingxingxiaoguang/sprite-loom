import assert from 'node:assert/strict'
import { topology } from './outline-metrics.js'
import { sameBackground } from './outline-path.js'
import { footprint } from './track-placement.js'
import { neighbor } from '../../src/timing.js'

// A diagnostic relaxation only. Ignore shape costs, connectedness, holes
// and stroke grouping. Test changes to A under the same temporal rules.
// Each integer index denotes one cell at one time, not a surface vertex.
export function extensionTest(frames, rules, loop) {
  const size = frames[0].base.length
  const base = new Uint8Array(frames.length * size),
    clauses = new Map()
  const mutable = (key) => {
    const f = frames[Math.floor(key / size)],
      q = key % size
    return f.base[q] ? f.cover[q] < 1 && f.areas[q] < 1 : f.areas[q] > 0
  }
  const add = (a, b, c) => {
    if (base[a] === base[c] && base[b] !== base[a]) return
    const triple = [a, b, c]
    for (const x of triple) {
      if (!mutable(x)) continue
      if (!clauses.has(x)) clauses.set(x, [])
      clauses.get(x).push(triple)
    }
  }
  for (const [t, f] of frames.entries()) base.set(f.base, t * size)
  for (let t = 0; t < frames.length; t++) {
    const p = neighbor(t, -1, frames.length, loop),
      s = neighbor(t, 1, frames.length, loop)
    if (p === null || s === null) continue
    for (let q = 0; q < size; q++) {
      if (![p, t, s].some((k) => mutable(k * size + q))) continue
      add(p * size + q, t * size + q, s * size + q)
    }
    for (const {
      cells: [x, y, z],
    } of rules[t])
      add(p * size + x, t * size + y, s * size + z)
  }

  return function extend(required, allowed, budget = 4096) {
    if (required.some((x) => !mutable(x) || !allowed(x))) return { status: 'impossible' }
    const queue = [required],
      seen = new Set([required.join(',')])
    for (let i = 0; i < queue.length; i++) {
      if (i >= budget) return { status: 'unknown' }
      const chosen = queue[i]
      const on = (q) => Boolean(base[q]) !== chosen.includes(q)
      let options
      check: for (const q of chosen)
        for (const [a, b, c] of clauses.get(q) ?? []) {
          if (on(a) !== on(c) || on(a) === on(b)) continue
          // Every completion has to flip at least one as-yet unchanged
          // member of this violating triple. Branch only on those cells.
          const next = [a, b, c].filter((k) => !chosen.includes(k) && mutable(k) && allowed(k))
          if (!options || next.length < options.length) options = next
          if (!next.length) break check
        }
      if (!options)
        return {
          status: 'possible',
          added: chosen.filter((q) => !base[q]),
          removed: chosen.filter((q) => base[q]),
        }
      for (const q of options) {
        const child = [...chosen, q].sort((a, b) => a - b),
          key = child.join(',')
        if (!seen.has(key)) {
          queue.push(child)
          seen.add(key)
        }
      }
    }
    return { status: 'impossible' }
  }
}

export function probeOmissions(frames, result, loop, n, supportOnly = false) {
  const size = frames[0].base.length
  const omitted = []
  for (const [t, choice] of result.tracked.entries())
    for (const { cells, id, points } of choice.lines) {
      if (cells.every((q) => result.dual[t].mask[q])) continue
      omitted.push({ t, cells, id, path: footprint(points, n) })
    }
  if (!omitted.length) return []
  const extend = extensionTest(frames, result.rules, loop)
  for (const row of omitted) {
    const keys = row.cells.map((q) => row.t * size + q)
    if (!supportOnly)
      row.candidates = extend(keys, (key) => result.domain[Math.floor(key / size)].has(key % size))
    row.support = extend(keys, (key) => {
      const f = frames[Math.floor(key / size)],
        q = key % size
      return !f.base[q] && f.cover[q] > 0 && f.areas[q] > 0
    })
    if (supportOnly) continue
    row.geometry = extend(keys, (key) => {
      const f = frames[Math.floor(key / size)],
        q = key % size
      return !f.base[q] && (f.cover[q] > 0 || f.areas[q] > 1e-8)
    })
    row.boundary = extend(keys, (key) => {
      const t = Math.floor(key / size),
        f = frames[t],
        q = key % size
      return f.base[q] ? t !== row.t || !row.path.includes(q) : f.cover[q] > 0
    })
  }
  return omitted
}

// Count-only comparisons can miss the simultaneous loss of an old island
// and creation of a new one. Map components through unchanged foreground.
export function preservesShape(before, after, oldLabels, newLabels) {
  if (
    after.holes !== before.holes ||
    after.dots > before.dots ||
    !sameBackground(oldLabels, newLabels) ||
    !sameBackground(newLabels, oldLabels)
  )
    return false
  const seen = new Map(),
    present = new Set()
  for (let i = 0; i < oldLabels.length; i++) {
    const a = oldLabels[i],
      b = newLabels[i]
    if (a <= 0 || b <= 0) continue
    if (seen.has(a) && seen.get(a) !== b) return false
    seen.set(a, b)
    present.add(b)
  }
  return seen.size === before.parts && present.size === after.parts
}

// Replay every positive witness against the independent audit's raw line
// intervals and the full screen timeline at all modified coordinates.
export function inspectOmissions(frames, omitted, loop, n, auditCells) {
  const size = n * n
  const base = new Uint8Array(size * frames.length)
  const labels = frames.map(() => new Int32Array(size))
  const shapes = frames.map((f, t) => {
    base.set(f.base, t * size)
    return topology(f.base, n, labels[t])
  })
  const turn = (m, a, b, c) => m[a] === m[c] && m[b] !== m[a]
  for (const row of omitted)
    for (const key of ['candidates', 'support', 'geometry', 'boundary']) {
      const result = row[key]
      if (result.status !== 'possible') continue
      const mask = base.slice()
      const edits = [...result.added, ...result.removed]
      for (const id of edits) mask[id] ^= 1
      assert.ok(row.path.every((q) => mask[row.t * size + q]))
      for (const [a, b, c] of auditCells) assert.ok(!turn(mask, a, b, c) || turn(base, a, b, c))
      for (const q of new Set(edits.map((k) => k % size))) {
        for (let t = 0; t < frames.length; t++) {
          const left = neighbor(t, -1, frames.length, loop),
            right = neighbor(t, 1, frames.length, loop)
          if (left === null || right === null) continue
          const a = left * size + q,
            b = t * size + q,
            c = right * size + q
          assert.ok(!turn(mask, a, b, c) || turn(base, a, b, c))
        }
      }
      if (key === 'boundary')
        result.values = result.added.map((id) => {
          const color = frames[Math.floor(id / size)].color[id % size]
          assert.equal(color >>> 24, 255)
          return color
        })
      result.changes = []
      for (const t of new Set(edits.map((k) => Math.floor(k / size)))) {
        const next = new Int32Array(size)
        const before = shapes[t],
          after = topology(mask.subarray(t * size, (t + 1) * size), n, next)
        result.changes.push({ t, before, after, stable: preservesShape(before, after, labels[t], next) })
      }
    }
}
