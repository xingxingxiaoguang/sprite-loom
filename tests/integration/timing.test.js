import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { bake } from '../../src/bake.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { reviewPages } from '../../src/delivery/review.js'
import { readFileSync } from 'node:fs'
import { frameAt, previewRate, timingFields } from '../../src/timing.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import job from '../../jobs/transitions.json' with { type: 'json' }
import { library } from '../../scripts/library/paths.js'

async function motion(id, clip) {
  const { options, entry } = await resolveInput({ source: 'library:' + id, clip }, process.cwd())
  const game = JSON.parse(readFileSync(join(library, entry.id + '.json')))
  const card = game.actions[options.clipIndex]
  return {
    result: await bake(options),
    card: {
      loop: card.loop,
      durationUs: card.durationUs,
      sourceSeconds: card.frames.map((f) => f.sourceSeconds),
      durationsUs: card.frames.map((f) => f.durationUs),
    },
  }
}

test('card, workbench and delivered timings agree at low and high native frame rates', async () => {
  for (const [id, name, us, loop] of [
    ['blobgl-wizard', 'HitRecieve', 300000, false],
    ['womgl-adventurer-2_75', 'Walk', 1666667, true],
  ]) {
    const { result: r, card } = await motion(id, name)
    const plan = r.timeline
    assert.equal(plan.durationUs, us)
    assert.equal(plan.loop, loop)
    assert.equal(r.stable.pairs, loop ? 24 : 23)
    for (const [key, value] of Object.entries(timingFields(plan))) assert.deepEqual(card[key], value)
    const preview = previewRate(plan, 24)
    assert.equal(frameAt(preview, 1000000, true), 0)
    assert.equal(frameAt(plan, us), loop ? 0 : 23)
    assert.equal(frameAt(plan, us * 10000, true), 0)
    assert.equal(plan.durationUs, us)
    assert.deepEqual(timingFields(plan).durationsUs, card.durationsUs)
  }
})

test('one-shots omit a spurious dodge seam and keep distinct runs even for whole-clip review', async (t) => {
  const { result: dodge } = await motion('adventurers-rogue-hooded', 'Dodge_Left')
  const { frames } = dodge.stable
  const delta = (a, b) => a.pixels.reduce((n, v, k) => n + Number(v >>> 24 !== b.pixels[k] >>> 24), 0)
  const peak = Math.max(...frames.slice(1).map((f, i) => delta(f, frames[i])))
  const wrap = delta(frames.at(-1), frames[0])
  t.diagnostic('Dodge_Left peak ' + peak + ' wrap ' + wrap)
  assert.ok(wrap > peak * 4)
  assert.equal(frames[0].changed, 0)
  assert.equal(dodge.stable.pairs, 23)
  for (const [id, name, expected] of [
    [
      'biggl-dino',
      'Duck',
      [
        [1, 2, 3],
        [20, 21, 22, 23, 24],
      ],
    ],
    [
      'mechgl-george',
      'Hello',
      [
        [1, 2],
        [23, 24],
      ],
    ],
  ]) {
    const { result: r } = await motion(id, name)
    assert.equal(r.stable.pairs, 23)
    assert.deepEqual(
      r.recovery.runs.map((run) => run.frames),
      expected,
    )
    if (name === 'Duck') {
      assert.equal(r.review.scope, 'clip')
      assert.equal(r.review.events.length, 1)
      assert.deepEqual(r.review.events[0].runs, r.recovery.runs)
      const pages = [...reviewPages(r)]
      assert.equal(pages[0].frames[0], 1)
      assert.equal(pages.at(-1).frames.at(-1), 24)
    } else assert.equal(r.recovery.reason, 'unsupported')
  }
})

test('standalone Run → Punch_Right → Idle uses the actual pairs at both cuts', async (t) => {
  const { run, detach } = projectRun(t)
  const input = { ...job, source: join(library, 'womgl-adventurer-2_75.glb') }
  const result = run(['-', 'cuts'], input)
  assert.deepEqual(result.queue, [])
  assert.deepEqual(result.warnings, [])
  const pack = readActionSet(detach('cuts'))
  const dirs = ['run', 'punch', 'idle']
  assert.deepEqual(
    pack.manifest.actions.map((a) => a.id),
    dirs,
  )
  const lengths = [1000000, 1041667, 2083333]
  let elapsed = 0
  const at = (us) => {
    for (const [i, id] of dirs.entries()) {
      if (us < lengths[i]) return pack.at(id, us)
      us -= lengths[i]
    }
  }
  for (let i = 0; i < 2; i++) {
    elapsed += lengths[i]
    assert.equal(at(elapsed - 1), pack.action(dirs[i]).frames[23])
    assert.equal(at(elapsed), pack.action(dirs[i + 1]).frames[0])
    const a = pack.pixels(at(elapsed - 1)),
      b = pack.pixels(at(elapsed))
    let diff = 0
    for (let k = 3; k < a.length; k += 4) if (a[k] !== b[k]) diff++
    assert.equal(diff, [263, 279][i])
  }
  const end = pack.action('punch').frames.at(-1)
  assert.equal(end.sourceSeconds, result.actions[1].duration)
  assert.equal(pack.at('punch', lengths[1]), end)
})
