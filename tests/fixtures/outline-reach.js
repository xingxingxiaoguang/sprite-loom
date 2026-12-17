// A disconnected frame is necessary for E to propose a stroke.
// This scan of delivered alpha masks gives an upper bound, not a defect count.
import { readFileSync } from 'node:fs'
import { library } from '../../scripts/library/paths.js'
import { readActionData } from './read-action-set.js'
import { topology } from './outline-metrics.js'

const entries = JSON.parse(readFileSync(library + 'index.json'))
const excluded = new Set(process.argv.slice(2))
const groups = {}
for (const { kind, id } of entries) {
  if (excluded.has(id)) continue
  const group = (groups[kind] ??= {
    models: 0,
    affected: 0,
    clips: 0,
    possible: 0,
    frames: 0,
    separated: 0,
    dots: 0,
    lead: null,
  })
  group.models++
  const path = library + id
  const pack = readActionData(JSON.parse(readFileSync(path + '.json')), readFileSync(path + '.png'))
  const n = pack.manifest.size
  const mask = new Uint8Array(n * n)
  let any = false
  for (const action of pack.manifest.actions) {
    group.clips++
    let frames = 0
    for (const frame of action.frames) {
      const pixels = pack.pixels(frame)
      for (let q = 0; q < mask.length; q++) mask[q] = pixels[4 * q + 3] !== 0
      const { parts, dots } = topology(mask, n)
      group.dots += dots
      group.frames++
      if (parts > 1) frames++
    }
    group.separated += frames
    if (!frames) continue
    any = true
    group.possible++
    if (frames > (group.lead?.frames ?? 0)) group.lead = { id, clip: action.id, frames }
  }
  if (any) group.affected++
}
console.log(JSON.stringify(groups, null, 2))
