import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { library } from '../../scripts/library/paths.js'
import { colorDistance } from '../../src/pipeline/render/resolve.js'
import { readActionData } from './read-action-set.js'
import { study } from './surface-study.js'
import { metric, outputs, perturb, apply, pilot, holdout } from './region-analysis.js'
import { mappingId, regionContrast } from './region-contrast.js'
import { regionEvidence } from './region-votes.js'
import { collectPairs, joins } from './covotes.js'

function analyze({ cache, world, fit, n, collect, frames, images, timeline }) {
  const rows = frames.map((f, t) => outputs(f, images[t]))
  // Only the original playback has an observer. Even a second zero-offset
  // render goes through the read-only probe path after sealing.
  const probe = () => perturb(cache, world, fit, n, collect.unobserved, rows[0])
  return { report: {}, solveMs: collect.unobserved.mapMs, pending: { rows, loop: timeline.loop, probe } }
}

function audit(rows, probes, pairs, baseline, guard, n) {
  const events = []
  const base = rows[0]
  for (const { dx, dy, shifted } of probes) {
    apply(shifted, 'shared', baseline)
    apply(shifted, 'checked', guard)
    for (let q = 0; q < n * n; q++) {
      if (!base.base[q] || !shifted.base[q]) continue
      const delta = (k) => colorDistance(base[k][q], shifted[k][q])
      if (delta('base') >= 18 || Math.max(delta('shared'), delta('checked')) < 18) continue
      const a = mappingId(base.base[q], base.pre[q]),
        b = mappingId(shifted.base[q], shifted.pre[q])
      const hit = pairs.paired(a, b)
      if (hit) assert.ok(delta('checked') < 18)
      events.push({
        dx,
        dy,
        x: q % n,
        y: Math.floor(q / n),
        original: delta('base'),
        before: delta('shared'),
        after: delta('checked'),
        hit,
        both: pairs.has(a) && pairs.has(b),
      })
    }
  }
  return events
}

const n = 64
for (const [id, ...names] of [...pilot, ...holdout]) {
  const pack = readActionData(
    JSON.parse(readFileSync(library + id + '.json')),
    readFileSync(library + id + '.png'),
  )
  const book = collectPairs(),
    clips = []
  function evidence(...args) {
    const unobserved = regionEvidence(...args)
    return Object.assign((t, v) => unobserved(t, v, book.record), { unobserved })
  }
  for (const name of names.sort()) clips.push((await study(id, name, pack, evidence, analyze)).pending)
  const pairs = book.seal()
  const baseline = regionContrast(clips, n)
  const guard = regionContrast(clips, n, 'pre', { baseline, pairs })
  const seen = []
  for (const [i, { rows, loop, probe }] of clips.entries()) {
    for (const row of rows) {
      apply(row, 'shared', baseline)
      apply(row, 'checked', guard)
    }
    const probes = probe()
    const result = audit(rows, probes, pairs, baseline, guard, n)
    const repeated = seen.find((s) =>
      s.row.base.every((c, q) => c === rows[0].base[q] && s.row.pre[q] === rows[0].pre[q]),
    )
    if (repeated) assert.deepEqual(probes, repeated.probes)
    else seen.push({ row: rows[0], probes })
    const counts = {}
    for (const k of ['base', 'shared', 'checked']) {
      const m = metric(rows, k, n, loop)
      for (const key of ['newSpatial', 'newTemporal', 'weak', 'weakTemporal']) assert.equal(m[key], 0)
      counts[k] = [m.changed, m.isolated, m.edges]
    }
    const events = repeated ? [] : result
    console.log(
      JSON.stringify({
        id,
        clip: names[i],
        pairs: guard.pairCount,
        repeated: !!repeated,
        ...counts,
        ...joins(rows, n, 'shared', 'checked'),
        events,
      }),
    )
  }
}
