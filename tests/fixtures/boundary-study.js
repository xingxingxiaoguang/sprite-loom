import assert from 'node:assert/strict'
import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { paletteVotes, supportAudit } from './region-palette.js'
import { runStudy } from './surface-study.js'
import { regionEvidence } from './region-votes.js'
import { regionContrast } from './region-contrast.js'
import { metric, apply, outputs, perturb, examples, pilot, holdout as validation } from './region-analysis.js'
import { splitChart, rgb444, unanimousPalette } from './region-split.js'

const batch = process.argv[2] === '--batch'
const holdout = batch
  ? [
      ['adventurers-barbarian', 'Walking_A', 'Running_A'],
      ['shipsgl-challenger', 'Hover', 'Roll'],
    ]
  : [
      ['adventurers-rogue-hooded', 'Walking_A', 'Running_A'],
      ['shipsgl-bob', 'Hover', 'Roll'],
    ]
const variants = {
  shared: 'pre',
  late: 'post',
  central: 'center',
  bounded: 'small',
  whole: 'consistent',
  anchored: 'local',
  global: 'popular',
  ...(batch ? { batch: 'material' } : {}),
}
const names = ['base', 'post', 'center', 'small', 'uniform', ...Object.keys(variants)]
const thresholds = [8, 12, 16, 18, 24, 32]

function evidence(cache, camera, n) {
  const collect = regionEvidence(cache, camera, n, splitChart)
  function inspect(t, views) {
    const f = collect(t, views)
    const { cover, color } = views.automatic
    f.edits.uniform = []
    for (let q = 0; q < color.length; q++) {
      if (cover[q] < 0.5) continue
      const c = rgb444(color[q])
      if (c !== color[q]) f.edits.uniform.push([q, c])
    }
    return f
  }
  return Object.assign(inspect, { stats: collect.stats, mapMs: collect.mapMs })
}
function analyze({ id, clip, n, poseAt, world, collect, frames, images, opaque, timeline }) {
  const rows = frames.map((f, t) => outputs(f, images[t]))
  const probes = [0, 6, 12, 18].map((index) => {
    const { cache, fit, t } = poseAt(index)
    const shifts = perturb(cache, world, fit, n, collect, rows[index], t, index !== 0)
    return { index, shifts }
  })
  const skips = Object.fromEntries(
    Object.keys(frames[0].skips).map((k) => [k, frames.reduce((s, f) => s + f.skips[k], 0)]),
  )
  return {
    report: { id, clip, opaque, atlas: collect.stats, skips },
    solveMs: collect.mapMs,
    edits: frames.map((f) => f.edits),
    pending: { rows, loop: timeline.loop, probes },
  }
}
function histogram() {
  return Object.fromEntries(
    names.map((key) => [
      key,
      { common: 0, changed: 0, total: 0, nearJump: 0, newStrong: 0, bins: thresholds.map(() => 0) },
    ]),
  )
}
function compare(r, a, b, q) {
  const raw = colorDistance(a.base[q], b.base[q])
  for (const k of names) {
    const delta = colorDistance(a[k][q], b[k][q])
    const x = r[k]
    x.common++
    if (delta) x.changed++
    x.total += delta
    if (raw <= 4 && delta >= 12) x.nearJump++
    if (raw < 18 && delta >= 18) x.newStrong++
    for (let i = 0; i < thresholds.length; i++) if (delta >= thresholds[i]) x.bins[i]++
  }
}
function finish(results, n) {
  const clips = results
    .slice()
    .sort((a, b) => (a.view.clip < b.view.clip ? -1 : a.view.clip > b.view.clip ? 1 : 0))
  const group = clips.map((c) => ({ rows: c.pending.rows, loop: c.pending.loop }))
  const palette = unanimousPalette(group)
  const allRows = group.flatMap((c) => c.rows)
  const select = paletteVotes(allRows)
  const audit = supportAudit(allRows)
  const material = batch ? paletteVotes(allRows, 'batch')(true) : null
  const local = select(true),
    popular = select(false)
  function propose(row) {
    row.consistent = palette(row)
    row.local = local(row)
    row.popular = popular(row)
    if (batch) row.material = material(row)
  }
  for (const { rows } of group) for (const row of rows) propose(row)
  const checked = { whole: new Map(), anchored: new Map(), global: new Map() }
  if (batch) checked.batch = new Map()
  const guards = Object.fromEntries(
    Object.entries(variants).map(([k, v]) => [k, regionContrast(group, n, v)]),
  )
  const seen = new Map()
  for (const {
    view,
    report,
    pending: { rows, loop, probes },
  } of clips) {
    for (const [t, row] of rows.entries()) {
      for (const [k, g] of Object.entries(guards)) view.edits[t][k] = apply(row, k, g)
      for (const [key, table] of Object.entries(checked))
        for (let q = 0; q < n * n; q++) {
          const a = row.base[q],
            b = row[key][q]
          if (table.has(a)) assert.equal(table.get(a), b)
          else table.set(a, b)
        }
      for (const key of ['small', 'bounded', 'uniform', ...Object.keys(checked)]) {
        for (const [q, c] of view.edits[t][key]) assert.ok(colorDistance(c, row.base[q]) <= 8)
      }
    }
    for (const k of names) {
      report[k] = metric(rows, k, n, loop)
      const outputs = new Map()
      let split = 0,
        merged = 0
      for (const row of rows)
        for (let q = 0; q < n * n; q++) {
          const a = row.base[q]
          if (!a) continue
          if (!outputs.has(a)) outputs.set(a, new Set())
          outputs.get(a).add(row[k][q])
          for (const i of [q % n === n - 1 ? -1 : q + 1, q + n]) {
            if (!row.base[i]) continue
            if (row.base[i] === a && row[k][i] !== row[k][q]) split++
            if (row.base[i] !== a && row[k][i] === row[k][q]) merged++
          }
        }
      report[k].split = split
      report[k].joined = merged
      report[k].maxOutputs = Math.max(0, ...[...outputs.values()].map((o) => o.size))
      assert.equal(report[k].edges, report.base.edges + split - merged)
      if (guards[k])
        for (const field of ['weak', 'weakTemporal', 'newSpatial', 'newTemporal'])
          assert.equal(report[k][field], 0)
    }
    assert.deepEqual(report.atlas, clips[0].report.atlas)
    report.global.support = audit(rows, 'global')
    report.anchored.support = audit(rows, 'anchored')
    assert.equal(report.anchored.support.region, report.anchored.changed)
    if (batch) {
      report.batch.support = audit(rows, 'batch')
      const { region, chartOnly, batchOnly } = report.batch.support
      assert.equal(region + chartOnly + batchOnly, report.batch.changed)
    }
    report.phase = histogram()
    report.diagonal = histogram()
    for (const { index, shifts } of probes) {
      const row = rows[index],
        samples = []
      const histogram = index === 0 ? report.phase : report.diagonal
      for (const { dx, dy, shifted } of shifts) {
        propose(shifted)
        for (const [k, g] of Object.entries(guards)) apply(shifted, k, g)
        for (let q = 0; q < n * n; q++) {
          if (!row.base[q] || !shifted.base[q]) continue
          compare(histogram, row, shifted, q)
          const delta = (k) => colorDistance(row[k][q], shifted[k][q])
          if (
            !index &&
            (batch
              ? delta('base') <= 4 && Math.max(delta('anchored'), delta('batch')) >= 12
              : delta('base') < 18 && (delta('late') >= 18 || delta('anchored') >= 18))
          )
            samples.push({ dx, dy, x: q % n, y: Math.floor(q / n) })
        }
      }
      if (!index)
        view.examples = examples(
          row,
          shifts,
          samples,
          n,
          batch ? ['base', 'anchored', 'batch'] : ['base', 'late', 'anchored'],
        )
    }
    const first = rows[0]
    const previous = seen.get(view.rgba[0])
    if (previous) {
      report.match = previous.clip
      for (const k of names) assert.deepEqual(first[k], previous.first[k])
    } else seen.set(view.rgba[0], { clip: view.clip, first })
  }
}
await runStudy({
  args: process.argv.slice(batch ? 3 : 2),
  name: batch ? 'batch-palette' : 'region-boundaries',
  variant: batch ? 'batch' : 'anchored',
  pilot,
  validation,
  holdout,
  evidence,
  analyze,
  finish,
})
