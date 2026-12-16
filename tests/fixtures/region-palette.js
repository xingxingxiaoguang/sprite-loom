import { colorDistance } from '../../src/pipeline/render/resolve.js'

// Only observed winners establish a color's support in a lit UV component.
// A skipped or untextured occurrence pins the color for the whole asset.
export function paletteVotes(rows, scope = 'region') {
  const keys = (row, q) =>
    scope === 'batch' ? (row.litBatch[q] ? [row.litBatch[q]] : undefined) : row.support.get(q)
  const colors = new Map(),
    local = new Map()
  for (const row of rows)
    for (let q = 0; q < row.base.length; q++) {
      const a = row.base[q]
      if (!a) continue
      if (!colors.has(a)) colors.set(a, { a, count: 0, zones: new Set() })
      const entry = colors.get(a)
      entry.count++
      const zones = keys(row, q)
      if (!zones) {
        entry.zones.add(0)
        continue
      }
      for (const zone of zones) {
        entry.zones.add(zone)
        if (!local.has(zone)) local.set(zone, new Set())
        local.get(zone).add(a)
      }
    }
  const order = [...colors.values()].sort((p, q) => q.count - p.count || p.a - q.a)
  const permits = (zones, b) => zones && [...zones].every((z) => local.get(z)?.has(b))
  return function select(useSurface) {
    const locked = [],
      map = new Map()
    for (const { a, zones } of order) {
      const target = locked.find((b) => colorDistance(a, b) <= 8 && (!useSurface || permits(zones, b)))
      if (target === undefined) locked.push(a)
      else map.set(a, target)
    }
    return (row) =>
      row.base.map((a, q) => {
        const b = map.get(a)
        return b && (!useSurface || permits(keys(row, q), b)) ? b : a
      })
  }
}

// Read-only audit. A primitive identifies a single material batch, which
// can be narrower than all meshes sharing that material. Require evidence
// for the entire source color class, not just one favorable pixel.
export function supportAudit(rows) {
  const groups = new Map()
  function observe(id, color) {
    if (!groups.has(id)) groups.set(id, new Set())
    groups.get(id).add(color)
  }
  const chart = (z) => Math.floor(z / 0x4000000) * 4 + (z % 4)
  const occurrences = new Map()
  for (const { base, litBatch, support } of rows)
    for (let q = 0; q < base.length; q++) {
      const a = base[q]
      if (!a) continue
      if (!occurrences.has(a)) occurrences.set(a, { batches: new Set(), zones: new Set() })
      const { batches, zones } = occurrences.get(a)
      const id = litBatch[q]
      batches.add(id)
      if (id) observe('b' + id, a)
      const local = support.get(q)
      if (!local) zones.add(0)
      else
        for (const z of local) {
          zones.add(z)
          observe('z' + z, a)
          observe('c' + chart(z), a)
        }
    }
  function level(a, b) {
    const { batches, zones } = occurrences.get(a)
    if (batches.has(0)) return 'unknown'
    for (const id of batches) if (!groups.get('b' + id).has(b)) return 'unsupported'
    if (zones.has(0)) return 'batchOnly'
    for (const z of zones) if (!groups.get('c' + chart(z)).has(b)) return 'batchOnly'
    for (const z of zones) if (!groups.get('z' + z).has(b)) return 'chartOnly'
    return 'region'
  }
  return (frames, k) => {
    const counts = { unknown: 0, unsupported: 0, batchOnly: 0, chartOnly: 0, region: 0 }
    const cache = new Map()
    for (const row of frames)
      for (let q = 0; q < row.base.length; q++) {
        const a = row.base[q],
          b = row[k][q]
        if (a === b) continue
        if (!cache.has(a)) cache.set(a, level(a, b))
        counts[cache.get(a)]++
      }
    return counts
  }
}
