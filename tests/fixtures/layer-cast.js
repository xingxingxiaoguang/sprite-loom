// Match the preview cohort in docs/measurements/redraw.md. The same
// camera, action lengths, and painting settings apply to every actor.
import { readFileSync } from 'node:fs'
import { library } from '../../scripts/library/paths.js'
const {
  layers,
  compare,
  actors: [{ project: sample }],
} = JSON.parse(readFileSync(new URL('../../jobs/redraw-layers.json', import.meta.url)))
const actors = []
const bonus = new Map([
  ['womgl-adventurer-2_75', 'Run'],
  ['adventurers-knight', 'Unarmed_Melee_Attack_Kick'],
  ['misc-kimono-female', 'Victory'],
  ['womgl-scifi', 'Kick_Left'],
  ['adventurers-mage', 'Spellcast_Long'],
  ['misc-pirate-male', 'Punch'],
  ['womgl-adventurer-4', 'Wave'],
  ['mengl-spacesuit', 'Run'],
  ['misc-knight-golden-female', 'Victory'],
  ['womgl-adventurer', 'Punch_Right'],
  ['misc-ninja-male', 'Roll'],
  ['mengl-king', 'Wave'],
  ['ual-mannequin', 'Dance_Loop'],
  ['adventurers-rogue-hooded', 'Dodge_Left'],
  ['misc-witch', 'Jump'],
  ['mengl-punk', 'Run'],
])
for (const { id, kind, clips, label, ratio } of JSON.parse(readFileSync(library + 'index.json'))) {
  if (kind !== '人形') continue
  const moves = [clips.find((c) => ['Walk', 'Walking_A', 'Walk_Loop'].includes(c.name))]
  if (bonus.has(id)) moves.push(clips.find((c) => c.name === bonus.get(id)))
  const actions = moves.map((c) => ({
    id: c.label,
    clip: c.name,
    loop: c.loop,
    frames: sample.actions[0].frames,
  }))
  const project = { ...sample, source: 'library:' + id, actions }
  actors.push({ id, title: label + (ratio ? ' · ' + ratio + ' 头身' : ''), project })
}
const dev = ['adventurers-knight', 'womgl-adventurer-2_75', 'adventurers-mage', 'womgl-scifi']
const rank = ({ id }) => (dev.includes(id) ? dev.indexOf(id) : dev.length)
actors.sort((a, b) => rank(a) - rank(b))
console.log(JSON.stringify({ actors, compare, layers }, null, 2))
