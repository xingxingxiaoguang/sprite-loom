import assert from 'node:assert/strict'
import { primitiveMap, resolvePixels } from '../../src/pipeline/render/resolve.js'

// Compare the provenance of two strokes, keeping an eight-connected path
// for the separating surface and four-neighbor contact for the strokes.
// Codes: 1 upper source, 2 lower source, 3 approved separator, 0/4 background/other.
export function strokeGap(labels, width) {
  const upper = new Int32Array(width).fill(-1)
  const lower = new Int32Array(width).fill(labels.length)
  let contact = false,
    a = 0,
    b = 0
  for (let i = 0; i < labels.length; i++) {
    const v = labels[i],
      x = i % width
    if (v === 1) {
      a++
      upper[x] = i
      if (
        (x && labels[i - 1] === 2) ||
        (x + 1 < width && labels[i + 1] === 2) ||
        labels[i - width] === 2 ||
        labels[i + width] === 2
      )
        contact = true
    }
    if (v === 2) {
      b++
      if (lower[x] === labels.length) lower[x] = i
    }
  }
  if (!a || !b) return { state: 'missing' }
  let columns = 0,
    clear = 0,
    last = -1,
    lo = -Infinity,
    hi = Infinity,
    continuous = true
  let min = Infinity,
    max = 0,
    other = 0
  for (let x = 0; x < width; x++) {
    if (upper[x] < 0 || lower[x] === labels.length) continue
    const start = (upper[x] - x) / width + 1,
      end = (lower[x] - x) / width - 1
    if (columns && x !== last + 1) continuous = false
    last = x
    columns++
    if (start > end) {
      continuous = false
      continue
    }
    let skin = true
    for (let i = upper[x] + width; i < lower[x]; i += width) if (labels[i] !== 3) skin = false
    if (!skin) {
      other++
      continue
    }
    clear++
    // Reachable rows form an interval. Each step may move by one row.
    lo = Math.max(lo - 1, start)
    hi = Math.min(hi + 1, end)
    if (lo > hi) continuous = false
    min = Math.min(min, end - start + 1)
    max = Math.max(max, end - start + 1)
  }
  const state = contact ? 'touch' : other ? 'other' : columns && continuous ? 'gap' : 'unknown'
  return { state, columns, clear, other, min: clear ? min : 0, max }
}

export function strokeRelation(top, bottom, n) {
  if (!top.length || !bottom.length) return 'missing'
  if (top.some((q) => bottom.includes(q))) return 'shared'
  for (const i of top)
    for (const j of bottom)
      if (Math.abs((i % n) - (j % n)) + Math.abs(Math.floor(i / n) - Math.floor(j / n)) === 1) return 'touch'
  return 'apart'
}

// Optimistic bound on clearing an existing contact. Keep one original cell
// per stroke plus every cell without separator evidence. Removing any other
// optional cell cannot create a new contact. No new stroke cells are allowed.
export function separationLimit(top, bottom, canClear, n) {
  const fixed = (list) => list.filter((q) => !canClear.has(q))
  const a = fixed(top),
    b = fixed(bottom)
  let possible = 'none'
  for (const i of top)
    for (const j of bottom) {
      // A shared pixel cannot be kept as just one of its contributors.
      if (bottom.includes(i) || top.includes(j)) continue
      if (strokeRelation([...a, i], [...b, j], n) !== 'apart') continue
      if (i % n === j % n && j - i >= 2 * n) return 'vertical'
      possible = 'apart'
    }
  return possible
}

function projectedBounds(c) {
  const vertices = new Map()
  for (const { index, start, batches } of c.layouts)
    for (const b of batches) {
      assert.ok(!b.sample, 'requires untextured source islands')
      for (let i = b.start; i < b.start + b.count; i += 3) {
        const id = b.source.tag(i)
        if (!vertices.has(id)) vertices.set(id, new Set())
        for (let j = i; j < i + 3; j++) vertices.get(id).add(start + (index ? index[j] : j))
      }
    }
  return function box(keys, { data, delta }) {
    const v = keys.flatMap((k) => [...vertices.get(k)])
    const range = (axis) => v.map((i) => data[4 * i + axis] + delta[2 * i + axis])
    const x = range(0),
      y = range(1),
      x0 = Math.floor(Math.min(...x)),
      y0 = Math.floor(Math.min(...y))
    return [x0, y0, Math.ceil(Math.max(...x)) - x0, Math.ceil(Math.max(...y)) - y0]
  }
}

// Same projected pose and occluders for every density. The one-cell
// resolver keeps the original primitive and color voting rules.
export function gapProbe(cache, n) {
  const bounds = projectedBounds(cache)
  const map = primitiveMap(cache)
  const resolutions = new Map([4, 32].map((d) => [d, resolvePixels(1, d, map)]))
  return (obs, [a, b, skin], inspect) => {
    const rect = bounds([a, b], obs),
      [x, y, w, h] = rect
    assert.ok(x >= 0 && y >= 0 && x + w <= n && y + h <= n)
    const result = { rect }
    const canClear = new Set()
    const locked = new Set()
    for (const d of [4, 8, 16, 32, 64]) {
      const stride = w * d,
        labels = new Uint8Array(stride * h * d)
      const resolve = obs.layout && resolutions.get(d)
      const top = [],
        bottom = []
      for (let row = 0; row < h; row++)
        for (let col = 0; col < w; col++) {
          const q = (y + row) * n + x + col
          const g = obs.tile(x + col, y + row, d)
          const win = resolve?.(g)
          if (win && d === 4) {
            assert.equal(win.color[0], obs.automatic.color[q])
            assert.equal(win.cover[0], obs.automatic.cover[q])
          }
          const winners = new Set()
          for (let k = 0; k < d * d; k++)
            if (g.faces[k]) {
              const id = g.tags[k]
              labels[(row * d + Math.floor(k / d)) * stride + col * d + (k % d)] =
                id === a ? 1 : id === b ? 2 : id === skin ? 3 : 4
              if (d === 64 && id === skin) canClear.add(q)
              if (
                win &&
                win.cover[0] >= 0.5 &&
                map.primitive[g.faces[k]] === map.primitive[win.face[0]] &&
                win.color[0] === g.rgba[k]
              )
                winners.add(id)
            }
          if (winners.has(a)) top.push(q)
          if (winners.has(b)) bottom.push(q)
          if (d === 4 && [...winners].some((id) => id !== a && id !== b)) locked.add(q)
        }
      result[d] = strokeGap(labels, stride)
      if (resolve) {
        result[d].reduced = strokeRelation(top, bottom, n)
        if (d === 4) {
          assert.deepEqual(top, obs.layout.sources.get(a).kept ?? [])
          assert.deepEqual(bottom, obs.layout.sources.get(b).kept ?? [])
          Object.assign(result, { top, bottom })
        }
      }
      inspect?.(d, labels)
    }
    if (obs.layout) {
      for (const q of locked) canClear.delete(q)
      result.limit = separationLimit(result.top, result.bottom, canClear, n)
    }
    return result
  }
}
