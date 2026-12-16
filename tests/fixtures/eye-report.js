// Read back a single --elastic or --holdout result, never mix the two cohorts.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { variants } from './eye-elastic.js'

const root = process.argv[2]
if (!root) throw new Error('Expected the output directory from eye-study.js --elastic or --holdout')
const clips = []
for (const name of readdirSync(root)) {
  const dir = join(root, name)
  const job = JSON.parse(readFileSync(join(dir, 'author/project.json')))
  for (const { id } of job.actions) {
    const rows = JSON.parse(readFileSync(join(dir, id + '.json')))
    clips.push(rows)
    for (const [i, r] of rows.entries()) if (r.gap) console.log(name, id, i + 1, r.contact.run[1], r.gap)
  }
}
const frames = clips.flat()
const pairs = frames.flatMap((r) => (r.audit ? [r.audit] : []))
if (!pairs.length) throw new Error('No audited pairs in result')
const failed = pairs.filter((a) => !a.exact)
console.log(
  'frames, audited, failed, max combinations',
  frames.length,
  pairs.length,
  failed.length,
  Math.max(...pairs.map((a) => a.total)),
)
console.log(
  'single-frame recoveries',
  Object.fromEntries(
    ['noX', 'noY', 'noGap', 'noCenter', 'free', 'width', 'tilt', 'both'].map((k) => [
      k,
      failed.filter((a) => a[k]).length,
    ]),
  ),
)

// A reversal is counted per component. An absent frame breaks both comparisons.
const turn = (x, y, z) => (y - x) * (z - y) < 0
const n = 128
function score(k, sharedOnly = false) {
  let drawn = 0,
    runs = 0,
    added = 0,
    missing = 0,
    contacts = 0,
    changes = 0,
    reversals = 0,
    error = 0,
    angle = 0
  for (const clip of clips) {
    const path = []
    for (const [i, r] of clip.entries()) {
      if (sharedOnly && !r.shared?.via) continue
      if (r[k]) drawn++
      if (!r[k]?.via) continue
      added++
      if (!path[i - 1]) runs++
      if (r.winners.some((s) => !s.length)) missing++
      if (r[k + 'Touching']) contacts++
      const [p, q] = r[k].cells
      const [a, b] = r.anchors
      const dx = b.x - a.x,
        dy = b.y - a.y
      const x = (q % n) - (p % n),
        y = Math.floor(q / n) - Math.floor(p / n)
      error += (x - dx) ** 2 + (y - dy) ** 2
      angle += (Math.atan2(Math.abs(x * dy - y * dx), x * dx + y * dy) * 180) / Math.PI
      path[i] = { model: [dx, dy], pixels: [x, y] }
      const u = path[i - 2],
        v = path[i - 1],
        w = path[i]
      if (v)
        for (const j of [0, 1]) {
          if (v.pixels[j] !== w.pixels[j]) changes++
          if (u && turn(u.pixels[j], v.pixels[j], w.pixels[j]) && !turn(u.model[j], v.model[j], w.model[j]))
            reversals++
        }
    }
  }
  return {
    drawn,
    runs,
    added,
    missing,
    contacts,
    changes,
    reversals,
    rms: added ? Math.sqrt(error / added).toFixed(3) : null,
    degrees: added ? (angle / added).toFixed(2) : null,
  }
}
console.table(Object.fromEntries(['center', ...variants].map((k) => [k, score(k)])))
if (frames.some((r) => r.shared?.via)) {
  console.log('matched on new shared runs')
  console.table({ both: score('both', true), shared: score('shared', true) })
}
