// Run on a local redraw task and its finished directory. Independently decode
// exported sprites, replay the source without controls, and verify that the
// control on the review page was the normal project render.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { resolveInput } from '../../scripts/cli/sources.js'
import { planProject } from '../../src/inputs/project.js'
import { redrawProject } from '../../src/redraw.js'
import { produce } from '../../src/produce.js'
import { readActionSet, readActionData } from './read-action-set.js'

const [path, out] = process.argv.slice(2)
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const task = read(path)
const report = read(join(out, 'stats.json'))
const html = readFileSync(join(out, 'review.html'), 'utf8')
const { gallery, palette } = JSON.parse(html.match(/const \{ palette, gallery \} = (\{.*\})\n/)[1])
assert.deepEqual(palette, report.palette)
const colors = new Set([0, ...palette.map((c) => Buffer.from(c.slice(1) + 'ff', 'hex').readUInt32LE(0))])
let total = 0
const aggregate = {}
for (const { id, project } of task.actors) {
  const pack = readActionSet(join(out, id, 'game'))
  const { packs } = gallery.find((a) => a.id === id)
  const {
    options: { file },
  } = await resolveInput({ source: project.source }, dirname(resolve(path)))
  const plan = await planProject(project, file)
  const entry = report.actors.find((a) => a.id === id)
  assert.deepEqual(plan.framing, entry.framing)
  assert.deepEqual(entry.project, project)
  const check = (key, result) => {
    assert.deepEqual(packs[key].manifest, result.manifest)
    assert.deepEqual(Buffer.from(packs[key].src.split(',')[1], 'base64'), Buffer.from(result.png))
  }
  if (task.compare) check('base', await produce(project, plan, file))
  let start = performance.now()
  const { outputs, clips } = await redrawProject(
    plan,
    file,
    { palette: task.palette, ramps: task.ramps, layers: task.layers },
    ({ action, view, versions }) => {
      const ms = Math.round(performance.now() - start)
      const saved = pack.action(action.id)
      const local = readActionData(packs.joint.manifest, Buffer.from(packs.joint.src.split(',')[1], 'base64'))
      const seen = new Set()
      for (const [t, { pixels }] of versions.joint.entries()) {
        const f = saved.frames[t]
        const image = pack.pixels(f, view.id)
        assert.equal(f.sourceSeconds, action.plan.sourceSeconds[t])
        assert.equal(f.durationUs, action.plan.endsUs[t] - (action.plan.endsUs[t - 1] ?? 0))
        assert.deepEqual(image, local.pixels(local.action(action.id).frames[t], view.id))
        for (let q = 0; q < pixels.length; q++) {
          const p = image.readUInt32LE(4 * q)
          assert.equal(p, pixels[q])
          assert.ok(colors.has(p))
        }
        seen.add(image.toString('base64'))
        total++
      }
      console.log(id, action.id, view.id, ms + 'ms', seen.size + '/' + action.frames + ' distinct')
      start = performance.now()
    },
  )
  check('joint', outputs.joint)
  assert.deepEqual(pack.manifest, outputs.joint.manifest)
  for (const [i, c] of clips.entries()) {
    const saved = entry.clips[i]
    assert.deepEqual(saved.metrics.joint, c.metrics.joint)
    assert.equal(saved.area, c.area)
    assert.equal(saved.shared, c.shared)
    assert.ok(c.shared <= c.area + 1e-6)
    if (!task.layers) assert.ok(c.energies.joint <= (saved.energies.spatial ?? Infinity) + 1e-6)
    if (task.layers) {
      assert.deepEqual(c.structure.frames, saved.structure.frames)
      assert.equal(c.structure.contrast.joint, saved.structure.contrast.joint)
    }
    for (const [k, m] of Object.entries(saved.metrics)) {
      const sums = (aggregate[k] ??= {})
      for (const [name, x] of Object.entries({ area: c.area, shared: c.shared, links: c.links, ...m })) {
        if (name !== 'colors') sums[name] = (sums[name] ?? 0) + x
      }
    }
  }
}
console.log({ total, aggregate })
