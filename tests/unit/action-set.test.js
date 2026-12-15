import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AnimationClip, Mesh, MeshStandardMaterial, PlaneGeometry, VectorKeyframeTrack } from 'three'
import { exportAnimated } from '../fixtures/skin-fixture.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import { actionSet } from '../../src/delivery/action-set.js'

// Source x bounds across the seven samples are [-2.0625, 2.9375].
// The 12% margin makes a 5.6 unit view. The unselected clip must not zoom it out.
async function movingCard() {
  const mesh = new Mesh(new PlaneGeometry(2.375, 1.75), new MeshStandardMaterial({ color: 0xff0000 }))
  mesh.name = 'Card'
  const clip = (name, x) =>
    new AnimationClip(name, -1, [
      new VectorKeyframeTrack(
        'Card.position',
        x.map((_, i) => i / 4),
        x.flatMap((u) => [u, 0, 0]),
      ),
    ])
  return exportAnimated(mesh, [
    clip('Bob', [0, 0.875, 0, -0.875, 0]),
    clip('Far', [0, 80, 0]),
    clip('Slide', [0, 0.875, 1.75, 2.625]),
  ])
}

const project = {
  source: './private.glb',
  direction: { id: 'front', yaw: 0, pitch: 0 },
  actions: [
    { id: 'idle', clip: 'Bob', frames: 4, loop: true },
    { id: 'roll', clip: 'Slide', frames: 3, loop: false },
  ],
}

test('a standalone action set preserves the origin, every RGBA cell and playback boundaries', async (t) => {
  const { dir, run, detach } = projectRun(t)
  mkdirSync(join(dir, 'author'))
  writeFileSync(join(dir, 'author/private.glb'), new Uint8Array(await movingCard()))
  writeFileSync(join(dir, 'author/actor.json'), JSON.stringify(project))
  const preview = run(['author/actor.json'])
  assert.deepEqual(
    preview.actions.map((a) => a.duration),
    [1, 0.75],
  )
  assert.ok(Math.abs(preview.framing.extent - 5.6) < 1e-9)
  const result = run(['author/actor.json', 'out'])
  assert.deepEqual(result.framing, preview.framing)
  assert.deepEqual(result.queue, [])
  assert.deepEqual(readdirSync(join(dir, 'out', 'game')).sort(), ['actions.json', 'atlas.png'])
  const pack = readActionSet(detach('out'))
  const { origin, ...direction } = pack.manifest.directions[0]
  assert.deepEqual(direction, project.direction)
  assert.ok(Math.abs(pack.manifest.pixelsPerUnit - 64 / 5.6) < 1e-9)
  assert.deepEqual(origin.map(Math.round), [27, 32])
  assert.doesNotMatch(JSON.stringify(pack.manifest), /private|\.glb|author|Bob|Slide/)
  assert.equal(pack.manifest.actions.length, 2)
  for (const [id, loop, starts] of [
    ['idle', true, [13, 23, 13, 3]],
    ['roll', false, [13, 23, 33]],
  ]) {
    const action = pack.action(id)
    assert.equal(action.loop, loop)
    assert.equal(action.durationUs, starts.length * 250000)
    assert.equal(action.frames.length, starts.length)
    for (const [i, x0] of starts.entries()) {
      const f = action.frames[i]
      assert.equal(f.sourceSeconds, [0, 0.25, 0.5, 0.75][i])
      assert.equal(f.durationUs, 250000)
      assert.deepEqual(f.cells[0].rect.slice(2), [64, 64])
      const expected = Buffer.alloc(64 * 64 * 4)
      for (let y = 22; y < 42; y++)
        for (let x = x0; x < x0 + 28; x++) expected.writeUInt32LE(0xff0000ff, 4 * (64 * y + x))
      assert.deepEqual(pack.pixels(f), expected, id + ' frame ' + i)
    }
  }
  for (const [id, us, index] of [
    ['idle', 0, 0],
    ['idle', 249999, 0],
    ['idle', 250000, 1],
    ['idle', 999999, 3],
    ['idle', 1000000, 0],
    ['roll', 0, 0],
    ['roll', 499999, 1],
    ['roll', 500000, 2],
    ['roll', 750000, 2],
    ['roll', 9999999, 2],
    ['idle', 0, 0],
  ])
    assert.equal(pack.at(id, us), pack.action(id).frames[index])
  assert.deepEqual(pack.pixels(pack.at('roll', 0)), pack.pixels(pack.at('idle', 0)))
})

test('native density separates pose size from travel, padding and the selected motion set', async (t) => {
  const { dir, run, detach, revise } = projectRun(t)
  writeFileSync(join(dir, 'private.glb'), new Uint8Array(await movingCard()))
  const job = { ...project, size: 96, pixelsPerUnit: 16 }
  const small = run(['-', 'small'], job)
  const large = run(['-', 'large'], { ...job, size: 128 })
  const single = run(['-'], { ...job, actions: [job.actions[0]] })
  for (const report of [small, large, single]) {
    assert.equal(report.pixelsPerUnit, 16)
    for (const pose of report.views[0].projected) {
      assert.deepEqual(pose.first, [38, 28])
      assert.deepEqual(pose.width, [38, 38])
      assert.deepEqual(pose.height, [28, 28])
    }
  }
  assert.deepEqual(small.views[0].projected.map((p) => p.id), ['idle', 'roll'])
  assert.deepEqual(large.pivot.canvas, small.pivot.canvas.map((x) => x + 16))
  const a = readActionSet(detach('small')), b = readActionSet(detach('large'))
  for (const { id, frames } of a.manifest.actions)
    for (const [i, frame] of frames.entries()) {
      const pixels = a.pixels(frame), padded = Buffer.alloc(128 * 128 * 4)
      for (let y = 0; y < 96; y++)
        padded.set(pixels.subarray(y * 384, (y + 1) * 384), ((y + 16) * 128 + 16) * 4)
      assert.deepEqual(b.pixels(b.action(id).frames[i]), padded)
    }
  const lock = revise('small', { type: 'lock' }, 'locked')
  assert.deepEqual(lock.framing, small.framing)
  assert.match(run(['-'], { ...job, framing: lock.framing, pixelsPerUnit: 17 }, 1).error, /pixelsPerUnit/)
  for (const pixelsPerUnit of [0, -2, null, '16', Number.MIN_VALUE])
    assert.match(run(['-'], { ...job, pixelsPerUnit }, 1).error, /pixelsPerUnit/)
  // Five units of travel including the card need 95 px plus a border on both sides.
  assert.match(run(['-', 'bad'], { ...job, pixelsPerUnit: 19 }, 1).error, /97.*128/)
  assert.equal(existsSync(join(dir, 'bad')), false)
  assert.equal(run(['-'], { ...job, pixelsPerUnit: 18.75 }).ok, true)
  assert.match(run(['-'], { ...job, pixelsPerUnit: 18.75, outline: true }, 1).error, /98/)
})

test('preflight lists invalid references together and never publishes a partial package', async (t) => {
  const { dir, run } = projectRun(t)
  writeFileSync(join(dir, 'private.glb'), new Uint8Array(await movingCard()))
  const bad = {
    ...project,
    actions: [
      ...project.actions,
      { id: 'a', clip: 'Missing', loop: false },
      { id: 'b', clip: 99, loop: false },
    ],
  }
  const check = run(['-'], bad, 1)
  assert.deepEqual(
    check.errors.map((e) => e.id),
    ['a', 'b'],
  )
  assert.deepEqual(
    check.actions.map((a) => a.duration),
    [1, 0.75],
  )
  assert.deepEqual(run(['-', 'broken'], bad, 1).errors, check.errors)
  assert.equal(existsSync(join(dir, 'broken')), false)
  for (const change of [
    { id: 'roll' },
    { frames: 0 },
    { frames: 999999 },
    { loop: 'false' },
    { loop: undefined },
    { unknown: 1 },
  ]) {
    const actions = [{ ...project.actions[0], ...change }, project.actions[1]]
    assert.equal(run(['-', 'broken'], { ...project, actions }, 1).ok, false)
    assert.equal(existsSync(join(dir, 'broken')), false)
  }
  mkdirSync(join(dir, 'existing'))
  assert.equal(run(['-', 'existing'], project, 1).ok, false)
  assert.deepEqual(readdirSync(join(dir, 'existing')), [])
  const single = { ...project, actions: [{ id: 'pose', clip: 2, frames: 1, loop: false }] }
  run(['-', 'one'], single)
  assert.equal(readActionSet(join(dir, 'one', 'game')).at('pose', 750000).durationUs, 750000)
})

test('the action atlas rejects missing, mismatched, clipped and empty frames', () => {
  const clock = { loop: false, durationUs: 1000000, sourceSeconds: [0], endsUs: [1000000] }
  const plan = {
    size: 32,
    views: [{ id: 'main', framing: { yaw: 0, pitch: 0 } }],
    actions: [
      { id: 'roll', name: 'Slide', loop: false, frames: 1, duration: 1, durationUs: 1000000, plan: clock },
    ],
  }
  const pixels = new Uint32Array(32 * 32)
  const clip = {
    n: 32,
    clip: 'Slide',
    duration: 1,
    timeline: clock,
    stable: { frames: [{ pixels, clipped: false }] },
  }
  const append = (clip) => actionSet(plan).append(clip, plan.views[0], plan.actions[0])
  assert.throws(() => actionSet(plan).finish(), /缺帧/)
  assert.throws(() => append({ ...clip, clip: 'Other' }), /不匹配/)
  for (const timeline of [undefined, { ...clock, sourceSeconds: [1] }, { ...clock, loop: true }])
    assert.throws(() => append({ ...clip, timeline }), /时间不匹配/)
  assert.throws(() => append(clip), /roll 第 1 帧为空/)
  pixels[0] = 0xffffffff
  clip.stable.frames[0].clipped = true
  assert.throws(() => append(clip), /roll 第 1 帧触边/)
})

test('authored stops reuse exact poses, single endpoints and a locked camera', async (t) => {
  const { dir, run } = projectRun(t)
  writeFileSync(join(dir, 'private.glb'), new Uint8Array(await movingCard()))
  const single = { id: 'roll', clip: 'Slide', frames: 4, loop: false, includeEnd: true }
  const input = { ...project, actions: [single], pivot: [1, 0, 0] }
  const preview = run(['-'], input)
  const locked = { ...input, framing: preview.framing }
  const baseline = run(['-', 'base'], locked)
  const pause = { ...single, durationsUs: [187500, 187500, 687500, 187500] }
  const held = run(['-', 'held'], { ...locked, actions: [pause] })
  assert.deepEqual(held.framing, baseline.framing)
  assert.deepEqual(held.origin, preview.origin)
  assert.equal(held.actions[0].durationUs, 1250000)
  assert.deepEqual(held.actions[0].plan.sourceSeconds, [0, 0.25, 0.5, 0.75])
  const original = readActionSet(join(dir, 'base', 'game'))
  const pack = readActionSet(join(dir, 'held', 'game'))
  const action = pack.action('roll')
  assert.equal(action.durationUs, 1250000)
  assert.deepEqual(pack.manifest.pivot.point, [1, 0, 0])
  assert.ok(Math.abs(pack.manifest.pivot.canvas[0] - pack.manifest.directions[0].origin[0] - 64 / 5.6) < 1e-8)
  assert.equal(pack.at('roll', 1062499), action.frames[2])
  assert.equal(pack.at('roll', 1062500), action.frames[3])
  const left = []
  for (const [i, f] of action.frames.entries()) {
    const pixels = pack.pixels(f)
    assert.deepEqual(pixels, original.pixels(original.action('roll').frames[i]))
    left.push((pixels.findIndex((v, k) => k % 4 === 3 && v !== 0) >> 2) % 64)
  }
  assert.deepEqual(left, [3, 13, 23, 33])
  const sparse = run(['-'], {
    ...locked,
    actions: [{ ...single, includeEnd: false, frames: 2, sourceSeconds: [0, 0.75] }],
  })
  assert.deepEqual(sparse.framing, held.framing)
  const outlined = { ...project, size: 32, outline: true, direction: { ...project.direction, yaw: 0.63 } }
  const { framing } = run(['-'], outlined)
  assert.equal(run(['-'], { ...outlined, framing }).locked, true)
  const tighter = run(['-'], { ...project, actions: [project.actions[0]] })
  const failed = run(['-', 'bad'], { ...project, framing: tighter.framing }, 1)
  assert.match(failed.error, /roll.*第 3 帧.*取景/)
  assert.equal(existsSync(join(dir, 'bad')), false)
  assert.match(run(['-'], { ...locked, size: 32 }, 1).error, /size|尺寸/)
  assert.equal(run(['-'], { ...locked, actions: [{ ...single, loop: true }] }, 1).ok, false)
  assert.equal(run(['-'], { ...locked, actions: [{ ...single, durationsUs: [10, 0, 1, 1] }] }, 1).ok, false)
})
