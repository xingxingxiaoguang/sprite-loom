import assert from 'node:assert/strict'
import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { pilot, holdout, outputs, metric, perturb, apply } from './region-analysis.js'
import { runStudy } from './surface-study.js'
import { regionContrast } from './region-contrast.js'
import { regionEvidence } from './region-votes.js'

const names = ['base', 'post', 'pre', 'safe', 'shared', 'late']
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
