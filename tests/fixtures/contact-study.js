// Local study of subpixel depth competition. All output stays in a fresh run.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { project, verify, eyeWinners, taps } from './stroke-project.js'
import { readActionSet } from './read-action-set.js'
import { contactPass } from './contact.js'

const n = 128
const cases = [
  ['womgl-scifi', ['2/2/1', '2/2/0', '2/0/0'], { hit: 'HitRecieve', interact: 'Interact' }],
  ['womgl-punk', ['2/4/1', '2/4/0', '2/0/0'], { kick: 'Kick_Left', interact: 'Interact' }],
  ['womgl-formal', ['0/1/3', '0/1/1', '0/0/0'], { punch: 'Punch_Right', wave: 'Wave' }],
  ['mengl-farmer', ['2/4/1', '2/4/0', '2/0/0'], { hit: 'HitRecieve', wave: 'Wave' }],
]
function snapshot(view, tags, primitive) {
  const { grid } = view
  const counts = [0, 0],
    occupied = new Set()
  for (let k = 0; k < grid.faces.length; k++) {
    if (!grid.faces[k]) continue
    const side = tags.indexOf(grid.tags[k])
    if (side !== 0 && side !== 1) continue
    counts[side]++
    occupied.add(Math.floor(k / (16 * n)) * n + Math.floor((k % (4 * n)) / 4))
  }
  const cells = [...occupied].map((q) => ({ q, tags: taps(grid, q), color: view.automatic.color[q] }))
  return { counts, cells, won: eyeWinners(view, primitive, tags[0], tags[1]) }
}
function compare({ base, local, uniform, stats }, tags, primitive, rgba) {
  const edits = []
  const a = base.automatic,
    b = local.automatic
  assert.deepEqual(a.cover, b.cover)
  for (let q = 0; q < n * n; q++) {
    assert.equal(rgba.readUInt32LE(q * 4), a.cover[q] >= 0.5 ? a.color[q] : 0)
    if (a.cover[q] >= 0.5 && a.color[q] !== b.color[q]) edits.push([q, b.color[q]])
  }
  verify({ edits }, rgba, base, primitive, tags)
  verify({ edits }, rgba, local, primitive, tags)
  const changes = []
  for (let k = 0; k < base.grid.faces.length; k++) {
    const original = base.grid.faces[k],
      next = local.grid.faces[k]
    if (original === next) continue
    assert.ok(original && next)
    const first = base.grid.tags[k],
      last = local.grid.tags[k]
    assert.ok(tags.includes(first) && tags.includes(last))
    assert.notEqual(first === tags[2], last === tags[2])
    assert.equal(next, uniform.grid.faces[k])
    assert.equal(local.grid.rgba[k], uniform.grid.rgba[k])
    changes.push(k)
  }
  return {
    base: snapshot(base, tags, primitive),
    local: snapshot(local, tags, primitive),
    uniform: uniform && snapshot(uniform, tags, primitive),
    stats,
    edits,
    changes,
  }
}
function summarize(rows) {
  const total = (field) => rows.reduce((s, r) => s + (r.stats[field] ?? 0), 0)
  const counts = {
    mixed: rows.filter((r) => !r.uniform).length,
    gained: total('gained'),
    returned: total('returned'),
    blocked: total('blocked'),
    conflicts: total('conflicts'),
    edits: rows.reduce((s, r) => s + r.edits.length, 0),
    frames: rows.filter((r) => r.edits.length).length,
  }
  for (const key of ['base', 'local']) {
    const stat = (counts[key] = { lost: 0, restored: 0, won: 0, switches: 0, holes: 0, flashes: 0 })
    for (const side of [0, 1]) {
      const present = rows.map((r) => r[key].won[side].length > 0)
      const visible = rows.map((r) => r.uniform?.counts[side] > 0)
      rows.forEach((r, t) => {
        if (visible[t] && !r[key].counts[side]) stat.lost++
        if (present[t]) stat.won++
        if (visible[t] && !r.base.counts[side] && present[t]) stat.restored++
        if (!visible[t] || !visible[t - 1] || present[t] === present[t - 1]) return
        stat.switches++
        if (visible[t + 1] && present[t + 1] === present[t - 1]) stat[present[t] ? 'flashes' : 'holes']++
      })
    }
  }
  return counts
}
async function study({ source, framing }, action, tags, pack) {
  const { options } = await resolveInput({ source, clip: action.clip }, process.cwd())
  const w = await makeScene({ ...options, framing, size: n, loop: false, frames: 24, details: 'scan' })
  const c = captureGeometry(w, 24),
    fit = fitRegions(c, w.camera, n),
    { primitive } = primitiveMap(c)
  const pass = contactPass(c, fit, w.camera, n, tags.slice(0, 2), tags[2])
  const rows = []
  for (const [t, f] of pack.action(action.id).frames.entries()) {
    const rgba = pack.pixels(f)
    pass(t, (obs) => rows.push(compare(obs, tags, primitive, rgba)))
  }
  console.log(source, action.id, JSON.stringify(summarize(rows)))
  return rows
}
mkdirSync('assets/runs', { recursive: true })
const dir = mkdtempSync('assets/runs/contact-study-')
console.log(dir)
for (const [name, tags, clips] of cases) {
  const path = dir + '/' + name
  const job = project(name, Object.keys(clips), path, clips),
    pack = readActionSet(path + '/game')
  for (const action of job.actions) {
    const rows = await study(job, action, tags, pack)
    writeFileSync(path + '/' + action.id + '.json', JSON.stringify(rows))
  }
}
