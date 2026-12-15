import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Group, AnimationClip, BoxGeometry, Mesh, MeshStandardMaterial, VectorKeyframeTrack } from 'three'
import { exportAnimated, skinFixture } from '../fixtures/skin-fixture.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'

const ids = ['front', 'east', 'back', 'west']
const action = { id: 'move', clip: 'Move', loop: true, frames: 2, durationsUs: [100000, 400000] }
const input = {
  source: 'marker.glb',
  pivot: [0.5, -0.5, 0],
  direction: { ids, yaw: 0, pitch: 0 },
  actions: [action],
}

async function marker() {
  const root = new Group()
  const pole = new Mesh(new BoxGeometry(0.25, 2, 0.25), new MeshStandardMaterial({ color: 0x00ff00 }))
  pole.position.x = 0.5
  const tag = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshStandardMaterial({ color: 0xff0000 }))
  tag.name = 'Tag'
  root.add(pole, tag)
  return exportAnimated(root, [
    new AnimationClip('Move', 1, [
      new VectorKeyframeTrack('Tag.position', [0, 0.5, 1], [1, 0, 2, 2, 0, 2, 1, 0, 2]),
    ]),
  ])
}

test('requested pixel density fits the union of directions and survives the framing lock', async (t) => {
  const { dir, run, revise, detach } = projectRun(t)
  writeFileSync(join(dir, input.source), new Uint8Array(await marker()))
  const job = { ...input, size: 128, pixelsPerUnit: 24 }
  const plan = run(['-', 'four'], job)
  assert.equal(plan.views.length, 4)
  for (const view of plan.views) {
    const [pose] = view.projected
    assert.equal(pose.id, 'move')
    assert.deepEqual(pose.height, [48, 48])
    assert.equal(view.framing.extent, 128 / 24)
  }
  assert.deepEqual(revise('four', { type: 'lock' }, 'fixed').views, plan.views)
  const pack = readActionSet(detach('fixed'))
  assert.equal(pack.manifest.pixelsPerUnit, 24)
  // The anchor is half a unit below the pole center, and image Y increases downward.
  assert.deepEqual(pack.manifest.pivot.canvas, [64, 76])
  // The first view alone fits in 96 pixels. Its opposite must keep the same pivot.
  assert.equal(run(['-'], { ...job, size: 96, direction: { id: 'front', yaw: 0, pitch: 0 } }).ok, true)
  assert.match(run(['-'], { ...job, size: 96 }, 1).error, /110.*128/)
})

test('four quarter turns share the pivot, clock and a measured two-unit pole after repacking', async (t) => {
  const { dir, run, detach, revise } = projectRun(t)
  writeFileSync(join(dir, input.source), new Uint8Array(await marker()))
  run(['-', 'grid'], input)
  const approved = revise('grid', { type: 'lock' }, 'fixed')
  run(['-', 'trim'], { ...input, framing: approved.framing, layout: 'trim' })
  const pack = readActionSet(detach('grid')),
    trim = readActionSet(detach('trim'))
  const { directions, pixelsPerUnit, pivot } = pack.manifest
  assert.deepEqual(
    directions.map((d) => d.id),
    ids,
  )
  assert.deepEqual(
    directions.map((d) => d.yaw),
    [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2],
  )
  assert.deepEqual(trim.manifest.directions, directions)
  assert.deepEqual(trim.manifest.pivot, pivot)
  // Max distance from pivot to the outer face is 2.25 units. Each side gets the same margin.
  const scale = 64 / (4.5 * 1.12)
  assert.ok(Math.abs(pixelsPerUnit - scale) < 1e-8)
  assert.ok(Math.abs(pivot.canvas[0] - 32) < 1e-8)
  assert.ok(Math.abs(pivot.canvas[1] - 32 - scale / 2) < 1e-8)
  for (const [i, d] of directions.entries()) {
    assert.ok(Math.abs(d.origin[0] - 32 - [-0.5, 0, 0.5, 0][i] * scale) < 1e-8)
    for (const us of [0, 99999, 100000, 499999, 500000, 600000]) {
      const frame = pack.at('move', us)
      const second = us % 500000 >= 100000
      assert.equal(frame.sourceSeconds, second ? 0.5 : 0)
      const data = pack.pixels(frame, d.id)
      assert.deepEqual(trim.pixels(trim.at('move', us), d.id), data)
      const red = [],
        green = []
      for (let k = 0; k < data.length; k += 4) {
        if (data[k] > data[k + 1]) red.push(((k >> 2) % 64) + 0.5)
        if (data[k + 1] > data[k]) green.push(k >> 8)
      }
      const x = second ? 1.5 : 0.5
      const expected = 32 + [x, -2, -x, 2][i] * scale
      assert.ok(Math.abs((Math.max(...red) + Math.min(...red)) / 2 - expected) < 0.6)
      assert.ok(Math.abs(Math.max(...green) - Math.min(...green) + 1 - 2 * scale) < 1)
    }
  }
  assert.ok(trim.action('move').frames[0].cells.every((c) => c.rect[2] < 64 && c.offset[0] > 0))
  const edit = revise('fixed', { type: 'hold', id: 'move', frame: 1, addUs: 1000 }, 'held')
  assert.deepEqual(
    edit.affected.map((a) => a.direction),
    ids,
  )
  const changed = readActionSet(detach('held'))
  for (const id of [...ids, ids[0]])
    assert.deepEqual(changed.pixels(changed.at('move', 100999), id), pack.pixels(pack.at('move', 0), id))
  for (const patch of [
    { direction: { ...input.direction, ids: ['a', 'b', 'A', 'd'] } },
    { direction: { ...input.direction, ids: ids.slice(1) } },
    { framing: approved.framing, pivot: [1, 0, 0] },
    { layout: 'none' },
  ])
    assert.equal(run(['-', 'bad'], { ...input, ...patch }, 1).ok, false)
  assert.equal(existsSync(join(dir, 'bad')), false)
})

test('a decision is bound to one view, even when all four share the same event number', async (t) => {
  const { run, revise, dir, detach } = projectRun(t)
  writeFileSync(join(dir, input.source), new Uint8Array(await skinFixture({ pulse: true })))
  const job = {
    ...input,
    pivot: [0.1, 0.2, 0.3],
    direction: { ids, yaw: -0.25, pitch: 0.12 },
    actions: [{ id: 'bend', clip: 0, loop: true }],
  }
  const initial = run(['-', 'auto'], job)
  const change = { type: 'choice', id: 'bend', event: 1, choice: 'base' }
  assert.match(revise('auto', change, 'bad', 1).error, /direction/)
  const a = revise('auto', { ...change, direction: ids[1] }, 'a')
  assert.deepEqual(
    a.affected.map((r) => r.direction),
    [ids[1]],
  )
  const b = revise('a', { ...change, direction: ids[3] }, 'b')
  const lock = revise('b', { type: 'lock' }, 'lock')
  assert.deepEqual(lock.views, initial.views)
  assert.deepEqual(lock.reviews, b.reviews)
  assert.deepEqual(
    lock.reviews.map((r) => r.events[0].choice),
    ['auto', 'base', 'auto', 'base'],
  )
  const undo = revise('b', { type: 'undo' }, 'back')
  assert.deepEqual(undo.reviews, a.reviews)
  const [p, q] = ['auto', 'a'].map((k) => readActionSet(detach(k)))
  for (const id of ids)
    for (const [i, f] of p.action('bend').frames.entries()) {
      if (id !== ids[1] || i !== 8)
        assert.deepEqual(p.pixels(f, id), q.pixels(q.action('bend').frames[i], id))
    }
})

test('the player rejects an incomplete direction, out-of-bounds crop or dishonest clock', async (t) => {
  const { readGame } = await import('../../src/delivery/reader.js')
  const { dir, run, detach } = projectRun(t)
  writeFileSync(join(dir, input.source), new Uint8Array(await marker()))
  run(['-', 'base'], input)
  const { manifest } = readActionSet(detach('base'))
  const game = readGame(manifest, 192, 192)
  assert.deepEqual(game.clocks[0].endsUs, [100000, 500000])
  for (const breakFrame of [
    (f) => f.cells.pop(),
    (f) => (f.cells[0].offset[1] = -1),
    (f) => (f.cells[0].rect[0] = 190),
    (f) => (f.cells[0].offset[0] = 1),
    (f) => f.durationUs++,
    (f) => (f.sourceSeconds = -1),
  ]) {
    const invalid = structuredClone(manifest)
    breakFrame(invalid.actions[0].frames[0])
    assert.throws(() => readGame(invalid, 192, 192))
  }
})
