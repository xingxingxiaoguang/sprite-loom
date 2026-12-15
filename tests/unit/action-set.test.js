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
  assert.deepEqual(readdirSync(join(dir, 'out')).sort(), ['actions.json', 'atlas.png'])
  const pack = readActionSet(detach('out'))
  assert.deepEqual(pack.manifest.direction, project.direction)
  assert.ok(Math.abs(pack.manifest.pixelsPerUnit - 64 / 5.6) < 1e-9)
  assert.deepEqual(pack.manifest.origin.map(Math.round), [27, 32])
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
      assert.deepEqual(f.rect.slice(2), [64, 64])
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
  assert.equal(readActionSet(join(dir, 'one')).at('pose', 750000).durationUs, 750000)
})

test('the action atlas rejects missing, mismatched, clipped and empty frames', () => {
  const plan = {
    size: 32,
    actions: [{ id: 'roll', name: 'Slide', loop: false, frames: 1, duration: 1, durationUs: 1000000 }],
  }
  const pixels = new Uint32Array(32 * 32)
  const clip = { n: 32, clip: 'Slide', duration: 1, stable: { frames: [{ pixels, clipped: false }] } }
  assert.throws(() => actionSet(plan).finish(), /缺帧/)
  assert.throws(() => actionSet(plan).append({ ...clip, clip: 'Other' }), /不匹配/)
  assert.throws(() => actionSet(plan).append(clip), /roll 第 1 帧为空/)
  pixels[0] = 0xffffffff
  clip.stable.frames[0].clipped = true
  assert.throws(() => actionSet(plan).append(clip), /roll 第 1 帧触边/)
})
