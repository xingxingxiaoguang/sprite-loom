import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { neighbor } from '../../src/timing.js'

// Opaque RGB pairs fit exactly into 48 integer bits.
export const mappingId = (a, b) => (a & 0xffffff) * 0x1000000 + (b & 0xffffff)
export function regionContrast(clips, n, proposal = 'pre', extra) {
  const id = mappingId
  const palette = new Map()
  const get = (row, q) => (row.base[q] ? palette.get(id(row.base[q], row[proposal][q])) : undefined)
  for (const { rows } of clips)
    for (const row of rows)
      for (let q = 0; q < n * n; q++) {
        const a = row.base[q],
          b = row[proposal][q]
        if (!a) continue
        const key = id(a, b)
        if (!palette.has(key))
          palette.set(key, {
            a,
            b,
            key,
            keep: a !== b && (!extra || extra.baseline.allows(a, b)),
            hits: 0,
            neighbors: new Set(),
          })
        palette.get(key).hits++
      }
  function connect(a, b) {
    if (!b || a === b || (!a.keep && !b.keep)) return
    a.neighbors.add(b)
    b.neighbors.add(a)
  }
  for (const { rows, loop } of clips)
    for (const [t, row] of rows.entries()) {
      const next = rows[neighbor(t, 1, rows.length, loop)]
      for (let q = 0; q < n * n; q++) {
        const a = get(row, q)
        if (!a) continue
        if (q % n < n - 1) connect(a, get(row, q + 1))
        if (q + n < n * n) connect(a, get(row, q + n))
        if (next) connect(a, get(next, q))
      }
    }
  let pairCount = 0
  if (extra) {
    // An unobserved winner always falls back to the original. It can
    // constrain a known winner but must never acquire a vote itself.
    const fixed = new Map()
    const endpoint = (key) => {
      if (palette.has(key)) return palette.get(key)
      if (!fixed.has(key))
        fixed.set(key, { a: 0xff000000 + Math.floor(key / 0x1000000), keep: false, neighbors: new Set() })
      return fixed.get(key)
    }
    pairCount = extra.pairs.each((left, right) => {
      if (palette.get(left)?.keep || palette.get(right)?.keep) connect(endpoint(left), endpoint(right))
    })
  }
  const order = [...palette.values()].sort((a, b) => b.hits - a.hits || a.key - b.key)
  const out = (p) => (p.keep ? p.b : p.a)
  // A rejected mapping stays rejected. Re-check only its incident pairs.
  const queue = order.slice()
  const reject = (p) => {
    if (p.keep) {
      p.keep = false
      queue.push(p)
    }
  }
  for (const p of queue)
    for (const q of p.neighbors) {
      const before = colorDistance(p.a, q.a)
      const safe = (a, b) => {
        const after = colorDistance(a, b)
        return (before >= 18 || after < 18) && (before < 32 || after * 2 >= before)
      }
      if (safe(out(p), out(q))) continue
      const onlyP = p.keep && safe(p.b, q.a),
        onlyQ = q.keep && safe(p.a, q.b)
      if (onlyP && (!onlyQ || p.hits > q.hits || (p.hits === q.hits && p.key < q.key))) reject(q)
      else if (onlyQ) reject(p)
      else {
        reject(p)
        reject(q)
      }
    }
  const accepted = new Set(order.filter((p) => p.keep).map((p) => p.key))
  function apply(row) {
    const edits = []
    for (let q = 0; q < row.base.length; q++) {
      const a = row.base[q],
        b = row[proposal][q]
      if (a !== b && accepted.has(id(a, b))) edits.push([q, b])
    }
    return edits
  }
  const known = (a, b) => palette.has(id(a, b))
  return {
    apply,
    pairCount,
    known,
    allows: (a, b) => accepted.has(id(a, b)),
    proposal,
    accepted: accepted.size,
    proposed: order.filter((p) => p.a !== p.b).length,
  }
}
