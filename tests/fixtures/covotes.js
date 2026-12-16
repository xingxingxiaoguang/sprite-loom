import { mappingId } from './region-contrast.js'

// Each set stores one cell at one light band. Index membership instead of
// materializing every pair of nodes (quadratic on a minified texture).
export function collectPairs() {
  const index = new Map()
  let closed = false
  function record(raw, mapped, bands, hits) {
    if (closed) throw Error('配对已封存')
    const groups = []
    for (let i = 0; i < hits; i++) {
      const group = (groups[bands[i]] ??= new Set())
      group.add(mappingId(raw[i], mapped[i]))
    }
    for (const group of groups)
      if (group)
        for (const k of group) {
          if (!index.has(k)) index.set(k, [])
          if (group.size > 1) index.get(k).push(group)
        }
  }
  function seal() {
    closed = true
    return {
      has: (key) => index.has(key),
      paired: (a, b) => a !== b && (index.get(a)?.some((group) => group.has(b)) ?? false),
      each: (visit) => {
        let count = 0
        for (const [a, groups] of index) {
          const seen = new Set()
          for (const group of groups)
            for (const b of group)
              if (a < b && !seen.has(b)) {
                seen.add(b)
                visit(a, b)
                count++
              }
        }
        return count
      },
    }
  }
  return { record, seal }
}

export function joins(rows, n, first, second) {
  let joined = 0,
    lost = 0,
    gained = 0
  for (const row of rows)
    for (let q = 0; q < n * n; q++) {
      if (!row.base[q]) continue
      for (const k of [q % n === n - 1 ? -1 : q + 1, q + n]) {
        if (!row.base[k] || row.base[q] === row.base[k]) continue
        const was = row[first][q] === row[first][k],
          now = row[second][q] === row[second][k]
        if (was) joined++
        if (was && !now) lost++
        if (!was && now) gained++
      }
    }
  return { joined, lost, gained }
}
