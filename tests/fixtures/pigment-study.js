import { readFileSync } from 'node:fs'
import { library } from '../../scripts/library/paths.js'
import { readActionData } from './read-action-set.js'
import { study } from './surface-study.js'
import { toneEvidence, toneTracks } from './tone-selection.js'

function evidence(...args) {
  const original = toneEvidence(...args)
  const selected = toneEvidence(...args, true)
  return (t, v) => {
    const { multi } = original(t, v)
    return { ...selected(t, v), multi }
  }
}
function analyze({ frames, timeline, opaque }) {
  const start = performance.now()
  const { links, candidates, protectedSpan, lit } = toneTracks(frames, timeline.loop)
  const report = {
    opaque,
    multi: 0,
    valid: 0,
    pair: 0,
    palette: 0,
    linked: 0,
    eligible: 0,
    triples: 0,
    flips: 0,
    covered: 0,
  }
  const allowed = new Set()
  for (const f of frames)
    for (const q of f.multi) {
      report.multi++
      const c = f.cells.get(q)
      if (!c) continue
      report.valid++
      if (c.min === c.max) continue
      report.pair++
      if (!f.fixed.has(c.low) || !f.fixed.has(c.high)) continue
      report.palette++
      if (!candidates.has(c)) continue
      report.linked++
      if (protectedSpan.has(c)) continue
      report.eligible++
      allowed.add(c)
    }
  for (const [a, b] of links) {
    const c = links.get(b)
    if (!c || ![a, b, c].some((v) => frames[v.t].multi.has(v.q))) continue
    report.triples++
    if (a.color !== c.color || a.color === b.color || lit.has(b)) continue
    report.flips++
    if ([a, b, c].some((v) => allowed.has(v))) report.covered++
  }
  return { report, solveMs: performance.now() - start }
}
for (const [id, ...clips] of [
  ['adventurers-mage', 'Walking_A', 'Running_A'],
  ['shipsgl-striker', 'Hover', 'Roll'],
]) {
  const pack = readActionData(
    JSON.parse(readFileSync(library + id + '.json')),
    readFileSync(library + id + '.png'),
  )
  for (const clip of clips) {
    const { report } = await study(id, clip, pack, evidence, analyze)
    console.log(JSON.stringify(report))
  }
}
