import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { neighbor } from '../../src/timing.js'
import { runStudy } from './surface-study.js'
import { regionContrast } from './region-contrast.js'
import { regionEvidence } from './region-votes.js'

const pilot = [
  ['adventurers-mage', 'Walking_A', 'Running_A'],
  ['shipsgl-striker', 'Hover', 'Roll'],
]
const holdout = [
  ['adventurers-knight', 'Walking_A', 'Running_A'],
  ['shipsgl-zenith', 'Hover', 'Roll'],
]
const names = ['base', 'post', 'pre', 'safe', 'shared', 'late']
function outputs(frame, original) {
  const row = { base: original }
  for (const [key, changes] of Object.entries(frame.edits)) {
    row[key] = original.slice()
    for (const [q, c] of changes) {
      assert.ok(original[q] >>> 24 === 255 && c >>> 24 === 255 && colorDistance(original[q], c) <= 24)
      row[key][q] = c
    }
  }
  return row
}
function metric(rows, key, n, loop) {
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
function perturb(cache, world, fit, n, collect, row) {
  const probes = []
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const camera = world.camera.clone()
    camera.projectionMatrix.elements[12] += dx / (4 * n)
    camera.projectionMatrix.elements[13] -= dy / (4 * n)
    const pass = cacheRaster(cache, fit, camera, n, 4)
    pass.project(0)
    pass.raster(true, (v) => {
      const { cover, color } = v.automatic
      const base = color.map((c, q) => (cover[q] >= 0.5 ? c : 0))
      const shifted = outputs(collect(0, v), base)
      if (!dx && !dy) {
        for (const k of ['base', 'post', 'pre']) assert.deepEqual(shifted[k], row[k])
      } else probes.push({ dx, dy, shifted })
    })
  }
  return probes
}
function apply(row, key, guard) {
  const edits = guard.apply(row)
  row[key] = row.base.slice()
  for (const [q, c] of edits) row[key][q] = c
  return edits
}
function phase(row, probes, guards, n) {
  const r = Object.fromEntries(
    names.map((k) => [k, { changed: 0, strong: 0, common: 0, newStrong: 0, unknown: 0 }]),
  )
  for (const { dx, dy, shifted } of probes) {
    for (const [key, guard] of Object.entries(guards)) apply(shifted, key, guard)
    for (let q = 0; q < row.base.length; q++) {
      if (!shifted.base[q] || !row.base[q]) continue
      const original = colorDistance(row.base[q], shifted.base[q])
      for (const k of names) {
        const diff = colorDistance(row[k][q], shifted[k][q])
        r[k].common++
        if (diff) r[k].changed++
        if (diff >= 18) r[k].strong++
        const guard = guards[k],
          a = shifted.base[q],
          b = guard && shifted[guard.proposal][q]
        const unseen = guard && !guard.known(a, b)
        if (unseen && a !== b) r[k].unknown++
        if (diff >= 18 && original < 18) {
          r[k].newStrong++
          if (!guard) continue
          if (unseen) r[k].unseenStrong = (r[k].unseenStrong ?? 0) + 1
          const samples = (r[k].samples ??= [])
          if (samples.length < 10)
            samples.push({ dx, dy, x: q % n, y: Math.floor(q / n), original, diff, unseen })
        }
      }
    }
  }
  return r
}

function analyze({ id, clip, n, world, cache, fit, collect, frames, images, opaque, timeline }) {
  const rows = frames.map((f, t) => outputs(f, images[t]))
  const probes = perturb(cache, world, fit, n, collect, rows[0])
  const report = { id, clip, opaque, atlas: collect.stats, different: 0 }
  for (const { post, pre } of rows) for (let i = 0; i < n * n; i++) if (post[i] !== pre[i]) report.different++
  report.skips = Object.fromEntries(
    Object.keys(frames[0].skips).map((k) => [k, frames.reduce((sum, f) => sum + f.skips[k], 0)]),
  )
  return {
    report,
    solveMs: collect.mapMs,
    edits: frames.map((f) => f.edits),
    pending: { rows, probes, loop: timeline.loop },
  }
}

// Small unfiltered crops only. The viewer marks the center with a CSS
// outline so it cannot affect any color on either side of the comparison.
function examples(row, probes, samples, n) {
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
    const pairs = ['base', 'late', 'shared'].map((key) => {
      const q = y * n + x
      return [colorDistance(row[key][q], shifted[key][q]), crop(row[key]), crop(shifted[key])]
    })
    return { dx, dy, x, y, pairs }
  })
}

function finish(results, n) {
  const start = performance.now()
  // Fix the constraint order independently of the requested action order.
  const clips = results
    .slice()
    .sort((a, b) => (a.view.clip < b.view.clip ? -1 : a.view.clip > b.view.clip ? 1 : 0))
  const group = clips.map((c) => c.pending)
  const shared = regionContrast(group, n)
  const late = regionContrast(group, n, 'post')
  console.log(clips[0].view.id, 'shared', Math.round(performance.now() - start))
  const seen = new Map()
  for (const { view, report, pending } of clips) {
    const { rows, probes, loop } = pending
    const guards = { safe: regionContrast([pending], n), shared, late }
    for (const [key, guard] of Object.entries(guards)) {
      for (const [t, row] of rows.entries()) view.edits[t][key] = apply(row, key, guard)
    }
    for (const name of names) report[name] = metric(rows, name, n, loop)
    for (const [key, guard] of Object.entries(guards)) {
      for (const k of ['newSpatial', 'newTemporal', 'amplified', 'weak', 'weakTemporal'])
        assert.equal(report[key][k], 0)
      report[key].accepted = guard.accepted
      report[key].proposed = guard.proposed
    }
    report.phase = phase(rows[0], probes, guards, n)
    view.examples = examples(rows[0], probes, report.phase.shared.samples ?? [], n)
    report.protectedDifference = rows.reduce(
      (s, row) => s + row.shared.reduce((a, c, i) => a + (c !== row.late[i]), 0),
      0,
    )
    // Equal appearance alone does not imply equal surface evidence.
    // Check exact equality of BOTH the input and the proposed mapping.
    report.repeated = []
    for (const [t, row] of rows.entries()) {
      const signature = view.rgba[t] + JSON.stringify(view.edits[t].pre)
      if (seen.has(signature)) {
        const old = seen.get(signature)
        if (old.clip === view.clip) continue
        const differences = (k) => row[k].reduce((s, c, q) => s + (c !== old.row[k][q]), 0)
        const same = {
          clip: old.clip,
          other: old.t + 1,
          frame: t + 1,
          safe: differences('safe'),
          shared: differences('shared'),
        }
        assert.equal(same.shared, 0)
        report.repeated.push(same)
      } else seen.set(signature, { clip: view.clip, t, row })
    }
  }
}
await runStudy({
  name: 'surface-regions',
  variant: 'shared',
  pilot,
  holdout,
  evidence: regionEvidence,
  analyze,
  finish,
})
