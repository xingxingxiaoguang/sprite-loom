import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { library } from '../../scripts/library/paths.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import job from '../../jobs/character.json' with { type: 'json' }

test('a confirmed shot and a single punch hold survive moving the five-action project, undo and redo', (t) => {
  const { dir, run, revise, detach } = projectRun(t)
  copyFileSync(join(library, 'womgl-adventurer-2_75.glb'), join(dir, 'actor.glb'))
  const source = { ...job, source: 'actor.glb' }
  const auto = run(['-', 'auto'], source)
  const initial = revise('auto', { type: 'lock' }, 'approved')
  assert.equal(initial.locked, true)
  assert.deepEqual(initial.framing, auto.framing)
  const edit = { type: 'hold', id: 'punch', frame: 15, addUs: 120000 }
  const preview = revise('approved', edit)
  assert.deepEqual(preview.recomputed, [])
  assert.deepEqual(
    preview.affected.map(({ id, direction, frames }) => [id, direction, frames]),
    [['punch', 'main', [15]]],
  )
  const held = revise('approved', edit, 'held')
  const ids = ['idle', 'walk', 'run', 'punch', 'roll']
  assert.deepEqual(held.affected, preview.affected)
  assert.deepEqual(
    held.recomputed,
    ids.map((id) => ({ id, direction: 'main' })),
  )
  assert.deepEqual(held.queue, [])
  assert.deepEqual(held.warnings, [])
  const original = detach('approved')
  for (const old of ['approved', 'auto']) renameSync(join(dir, old), join(dir, 'gone-' + old))
  const undo = revise('held', { type: 'undo' }, 'back')
  assert.deepEqual(undo.framing, initial.framing)
  assert.equal(undo.locked, true)
  const redo = revise('back', { type: 'redo' }, 'again')
  assert.deepEqual(redo.affected, held.affected)
  run(['again/author/project.json', 'clean'])
  for (const file of ['atlas.png', 'actions.json']) {
    const read = (name) => readFileSync(join(dir, name, 'game', file))
    assert.deepEqual(read('back'), readFileSync(join(original, file)))
    assert.deepEqual(read('again'), read('held'))
    assert.deepEqual(read('clean'), read('held'))
  }
  const final = detach('again')
  unlinkSync(join(dir, 'actor.glb'))
  const a = readActionSet(original),
    b = readActionSet(final)
  assert.deepEqual(
    b.manifest.actions.map((a) => a.id),
    ids,
  )
  assert.deepEqual(a.manifest.directions, b.manifest.directions)
  assert.deepEqual(a.manifest.pivot, b.manifest.pivot)
  assert.equal(a.manifest.pixelsPerUnit, b.manifest.pixelsPerUnit)
  assert.equal(b.action('punch').durationUs, 1161667)
  assert.equal(a.at('punch', 651042), a.action('punch').frames[15])
  assert.equal(b.at('punch', 771041), b.action('punch').frames[14])
  assert.equal(b.at('punch', 771042), b.action('punch').frames[15])
  for (const id of ids) {
    if (id !== 'punch') assert.deepEqual(a.action(id), b.action(id))
    for (let i = 0; i < 24; i++) {
      const f = a.action(id).frames[i],
        g = b.action(id).frames[i]
      assert.equal(g.sourceSeconds, f.sourceSeconds)
      assert.equal(g.durationUs - f.durationUs, id === 'punch' && i === 14 ? 120000 : 0)
      assert.deepEqual(b.pixels(g), a.pixels(f))
    }
  }
})
