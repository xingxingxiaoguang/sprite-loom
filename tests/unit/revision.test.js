import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { skinFixture } from '../fixtures/skin-fixture.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'

const source = 'actor.glb'
const bend = { id: 'bend', clip: 0, loop: true }
const hold = { type: 'hold', id: 'bend', frame: 9, addUs: 100000 }

test('a decision is scoped to the action, direction, poses and candidate, independently of display time', async (t) => {
  const { dir, run, revise, detach } = projectRun(t)
  writeFileSync(join(dir, source), new Uint8Array(await skinFixture({ pulse: true })))
  const job = { source, actions: [{ ...bend, id: 'other' }, bend] }
  const auto = run(['-', 'auto'], job)
  const info = auto.reviews.find((r) => r.id === 'bend')
  assert.deepEqual(info.events[0].frames, [9])
  assert.deepEqual(info.events[0].pages[0].frames, [8, 9, 10])
  assert.ok(existsSync(join(dir, 'auto', info.events[0].pages[0].file)))
  const choice = { type: 'choice', id: 'bend', event: 1, choice: 'base' }
  const saved = revise('auto', choice, 'saved')
  assert.deepEqual(
    saved.reviews.map((r) => r.events[0].choice),
    ['auto', 'base'],
  )
  assert.deepEqual(saved.affected, [
    { id: 'bend', direction: 'main', reason: 'choice', event: 1, scope: 'segment', frames: [9] },
  ])
  const selected = revise('saved', { ...choice, choice: 'candidate' }, 'yes')
  assert.equal(selected.reviews[1].events[0].choice, 'candidate')
  const back = revise('saved', { type: 'undo' }, 'reset')
  assert.equal(back.reviews[1].events[0].choice, 'auto')
  const timed = revise('saved', hold, 'longer')
  assert.equal(timed.reviews[1].events[0].choice, 'base')
  assert.equal(timed.reviews[1].signature, info.signature)
  assert.equal(timed.actions[1].durationUs, 1100000)
  const [a, b, c, d, e] = ['auto', 'saved', 'yes', 'reset', 'longer'].map((name) =>
    readActionSet(detach(name)),
  )
  for (const id of ['other', 'bend'])
    for (const [i, frame] of a.action(id).frames.entries()) {
      const original = a.pixels(frame)
      const get = (pack) => pack.pixels(pack.action(id).frames[i])
      if (id === 'bend' && i === 8) assert.notDeepEqual(get(b), original)
      else assert.deepEqual(get(b), original)
      assert.deepEqual(get(c), original)
      assert.deepEqual(get(d), original)
      assert.deepEqual(get(e), get(b))
    }
  const input = JSON.parse(readFileSync(saved.project))
  const [review] = input.actions[1].reviews
  const invalid = (patch) => run(['-', 'bad'], { ...input, ...patch }, 1)
  assert.match(invalid({ direction: { id: 'side', yaw: -0.25, pitch: 0.12 } }).errors[0].error, /方向/)
  assert.match(invalid({ actions: [{ ...bend, id: 'other', reviews: [review] }] }).errors[0].error, /动作/)
  const stale = invalid({
    actions: [job.actions[0], { ...bend, reviews: [{ ...review, signature: 'stale' }] }],
  })
  assert.deepEqual(stale.recomputed, [{ id: 'other', direction: 'main' }])
  assert.deepEqual(stale.incomplete, ['other', 'bend'])
  assert.match(stale.error, /bend.*复核/)
  const seconds = auto.actions[1].plan.sourceSeconds.slice()
  seconds[1] += 0.001
  const rejected = revise('saved', { type: 'poses', id: 'bend', sourceSeconds: seconds }, 'bad', 1)
  assert.match(rejected.error, /bend.*复核/)
  assert.equal(existsSync(join(dir, 'bad')), false)
  assert.ok(!readdirSync(dir).some((name) => name.startsWith('.spriteloom-')))
  assert.equal(
    revise('saved', { ...choice, choice: 'auto' }, 'auto-again').reviews[1].events[0].choice,
    'auto',
  )
})

test('source replacement, missing clips and locked overflow preserve the last successful result', async (t) => {
  const { dir, run, revise } = projectRun(t)
  const path = join(dir, source)
  writeFileSync(path, new Uint8Array(await skinFixture()))
  const job = {
    source,
    actions: [
      { ...bend, frames: 2 },
      { ...bend, id: 'b', frames: 2 },
    ],
  }
  const auto = run(['-', 'auto'], job)
  const saved = revise('auto', { type: 'lock' }, 'saved')
  const before = readFileSync(saved.manifest)
  const poses = { type: 'poses', id: 'bend', sourceSeconds: [0, 0.25] }
  const free = revise('auto', poses, 'free')
  assert.notDeepEqual(free.framing, auto.framing)
  assert.deepEqual(free.affected[0].frames, [2])
  assert.equal(free.affected[0].framingChanged, true)
  assert.equal(free.affected[1].reason, 'framing')
  assert.deepEqual(
    free.affected.map((a) => a.id),
    ['bend', 'b'],
  )
  const clipped = revise('saved', poses, 'bad', 1)
  assert.match(clipped.error, /bend 第 2 帧.*取景/)
  const missing = run(
    ['-', 'bad'],
    { ...job, framing: saved.framing, actions: [bend, { ...bend, id: 'b', clip: 'missing' }] },
    1,
  )
  assert.deepEqual(
    missing.errors.map((e) => e.id),
    ['b'],
  )
  assert.deepEqual(missing.incomplete, ['bend', 'b'])
  for (const edit of [
    { ...hold, frame: 0 },
    { ...hold, frame: 2, addUs: -1 },
    { type: 'choice', id: 'n', event: 1, choice: 'auto' },
    { type: 'lock' },
    { type: 'redo' },
    { type: 'undo', id: 'b' },
  ]) {
    assert.equal(revise('saved', edit, 'bad', 1).ok, false)
  }
  writeFileSync(path, new Uint8Array(await skinFixture({ pulse: true })))
  assert.match(revise('saved', { ...hold, frame: 1 }, 'bad', 1).error, /源文件.*失效/)
  assert.match(run(['saved/author/project.json', 'bad'], undefined, 1).error, /源文件.*失效/)
  assert.match(revise('auto', { type: 'lock' }, 'bad', 1).error, /源文件.*失效/)
  assert.equal(existsSync(join(dir, 'bad')), false)
  assert.deepEqual(readFileSync(saved.manifest), before)
})

test('a whole-clip choice affects every pose, and a new edit after undo clears redo', async (t) => {
  const { dir, run, revise } = projectRun(t)
  writeFileSync(join(dir, source), new Uint8Array(await skinFixture({ bursts: true })))
  run(['-', 'auto'], { source, actions: [{ ...bend, frames: 36 }] })
  const saved = revise('auto', { type: 'choice', id: 'bend', event: 1, choice: 'base' }, 'saved')
  assert.equal(saved.affected[0].scope, 'clip')
  assert.equal(saved.affected[0].frames.length, 36)
  assert.equal(saved.reviews[0].events[0].runs.length, 2)
  revise('saved', { type: 'undo' }, 'back')
  revise('back', hold, 'branch')
  assert.match(revise('branch', { type: 'redo' }, 'bad', 1).error, /重做/)
  writeFileSync(saved.project, JSON.stringify({ ...JSON.parse(readFileSync(saved.project)), outline: true }))
  assert.match(revise('saved', hold, 'bad', 1).error, /project/)
  assert.equal(existsSync(join(dir, 'bad')), false)
})
