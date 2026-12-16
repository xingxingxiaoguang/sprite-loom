import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { neighbor } from '../../src/timing.js'

export const pilot = [
  ['adventurers-mage', 'Walking_A', 'Running_A'],
  ['shipsgl-striker', 'Hover', 'Roll'],
]
export const holdout = [
  ['adventurers-knight', 'Walking_A', 'Running_A'],
  ['shipsgl-zenith', 'Hover', 'Roll'],
]
export function outputs(frame, original) {
  const row = { base: original }
  for (const [key, changes] of Object.entries(frame.edits)) {
    row[key] = original.slice()
    for (const [q, c] of changes) {
      assert.ok(original[q] >>> 24 === 255 && c >>> 24 === 255 && colorDistance(original[q], c) <= 24)
      row[key][q] = c
    }
  }
  if (frame.support) {
    row.support = frame.support
    row.litBatch = frame.litBatch
  }
  return row
}
export function metric(rows, key, n, loop) {
  const r = {
    changed: 0,
    frames: 0,
    first: null,
    peak: 0,
    edges: 0,
    isolated: 0,
    strong: 0,
    weak: 0,
    merged: 0,
    flips: 0,
    strongFlips: 0,
    added: 0,
    addedStrong: 0,
    amplified: 0,
    newSpatial: 0,
    newTemporal: 0,
    weakTemporal: 0,
    steps: 0,
    variation: 0,
    example: null,
  }
  const palette = new Set()
  for (const [t, row] of rows.entries()) {
    const colors = new Set()
    const a = neighbor(t, -1, rows.length, loop),
      b = neighbor(t, 1, rows.length, loop)
    const prev = rows[a],
      next = rows[b]
    const base = row.base,
      p = row[key]
    let changed = false
    for (let q = 0; q < n * n; q++) {
      if (!base[q]) continue
      const x = q % n,
        y = Math.floor(q / n)
      palette.add(p[q])
      colors.add(p[q])
      if (p[q] !== base[q]) {
        r.changed++
        changed = true
        r.first ??= [t + 1, x, y]
      }
      if (
        (!x || p[q - 1] !== p[q]) &&
        (x === n - 1 || p[q + 1] !== p[q]) &&
        p[q - n] !== p[q] &&
        p[q + n] !== p[q]
      )
        r.isolated++
      for (const k of [x === n - 1 ? -1 : q + 1, q + n]) {
        if (!p[k]) continue
        if (p[k] !== p[q]) r.edges++
        const delta = colorDistance(base[k], base[q])
        if (delta < 18 && colorDistance(p[k], p[q]) >= 18) r.newSpatial++
        if (delta >= 32) {
          r.strong++
          if (2 * colorDistance(p[k], p[q]) < delta) r.weak++
          if (p[k] === p[q]) r.merged++
        }
      }
      const left = prev?.base[q] ? colorDistance(prev.base[q], base[q]) : null
      const middle = prev?.base[q] ? colorDistance(prev[key][q], p[q]) : null
      if (left !== null && left < 18 && middle >= 18) r.newTemporal++
      if (left >= 32 && middle * 2 < left) r.weakTemporal++
      if (middle >= 18) r.steps++
      if (!prev?.base[q] || !next?.base[q]) continue
      r.variation +=
        (middle + colorDistance(p[q], next[key][q]) - colorDistance(prev[key][q], next[key][q])) / 2
      const flip = (k) => (prev[k][q] === next[k][q] ? colorDistance(prev[k][q], row[k][q]) : 0)
      const before = flip('base'),
        after = flip(key)
      if (after) r.flips++
      if (after >= 18) r.strongFlips++
      if (after && !before) r.added++
      if (after >= 18 && before < 18) {
        r.addedStrong++
        if (left < 18 || colorDistance(next.base[q], base[q]) < 18) r.amplified++
        r.example ??= [t + 1, x, y]
      }
    }
    if (changed) r.frames++
    r.peak = Math.max(r.peak, colors.size)
  }
  return { ...r, colors: palette.size }
}
// Keep only the color buffers for the phase probe. No camera offsets enter
// the graph, and we can release all geometry before reading the next clip.
export function perturb(cache, world, fit, n, collect, row, t = 0, diagonal = false) {
  const probes = []
  const offsets = diagonal
    ? [
        [0.5, 0.5],
        [-0.5, 0.5],
        [0.5, -0.5],
        [-0.5, -0.5],
      ]
    : [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
  for (const [dx, dy] of [[0, 0], ...offsets]) {
    const camera = world.camera.clone()
    camera.projectionMatrix.elements[12] += dx / (4 * n)
    camera.projectionMatrix.elements[13] -= dy / (4 * n)
    const pass = cacheRaster(cache, fit, camera, n, 4)
    pass.project(t)
    pass.raster(true, (v) => {
      const { cover, color } = v.automatic
      const base = color.map((c, q) => (cover[q] >= 0.5 ? c : 0))
      const shifted = outputs(collect(t, v), base)
      if (!dx && !dy) {
        for (const k of Object.keys(shifted)) assert.deepEqual(shifted[k], row[k])
      } else probes.push({ dx, dy, shifted })
    })
  }
  return probes
}
export function apply(row, key, guard) {
  const edits = guard.apply(row)
  row[key] = row.base.slice()
  for (const [q, c] of edits) row[key][q] = c
  return edits
}

// Small unfiltered crops only. The viewer marks the center with a CSS
// outline so it cannot affect any color on either side of the comparison.
export function examples(row, probes, samples, n, variants = ['base', 'late', 'shared']) {
  return samples.map(({ dx, dy, x, y }) => {
    const { shifted } = probes.find((p) => p.dx === dx && p.dy === dy)
    function crop(pixels) {
      const data = Buffer.alloc(11 * 11 * 4)
      for (let i = 0; i < 121; i++) {
        const a = x + (i % 11) - 5,
          b = y + Math.floor(i / 11) - 5
        if (a >= 0 && a < n && b >= 0 && b < n) data.writeUInt32LE(pixels[b * n + a], 4 * i)
      }
      return data.toString('base64')
    }
    const pairs = variants.map((key) => {
      const q = y * n + x
      return [colorDistance(row[key][q], shifted[key][q]), crop(row[key]), crop(shifted[key])]
    })
    return { dx, dy, x, y, pairs }
  })
}
