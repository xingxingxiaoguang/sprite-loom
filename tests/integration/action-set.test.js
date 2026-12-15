import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { Vector3 } from 'three'
import job from '../../jobs/action-set.json' with { type: 'json' }
import { bake, makeScene } from '../../src/bake.js'
import { library } from '../../scripts/library/paths.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'

test('renamed ordinary GLB delivers both actions without library lookup or a per-action camera', async (t) => {
  const { dir, run, detach } = projectRun(t)
  const source = 'anonymous.glb',
    path = join(dir, source)
  copyFileSync(library + 'womgl-adventurer-2_75.glb', path)
  const project = { ...job, source }
  const file = new Uint8Array(readFileSync(path)).buffer
  const report = run(['-', 'pair'], project)
  const reverse = run(['-', 'reversed'], { ...project, actions: project.actions.toReversed() })
  for (const r of [report, reverse]) {
    assert.ok(r.ok)
    for (const field of ['errors', 'warnings', 'queue']) assert.deepEqual(r[field], [])
  }
  assert.deepEqual(report.framing, reverse.framing)
  const dirs = [detach('pair'), detach('reversed')]
  unlinkSync(path)
  const [pack, other] = dirs.map(readActionSet)
  const { manifest } = pack
  for (const m of [manifest, other.manifest]) {
    const { origin, ...direction } = m.directions[0]
    assert.deepEqual(direction, job.direction)
    assert.deepEqual(origin, manifest.directions[0].origin)
    assert.equal(m.pixelsPerUnit, manifest.pixelsPerUnit)
    assert.equal(m.actions.length, 2)
  }
  const occupied = new Set()
  for (const [id, clip, clipIndex, loop, durationUs] of [
    ['idle', 'Idle', 0, true, 2083333],
    ['roll', 'Roll', 5, false, 1666667],
  ]) {
    const a = pack.action(id),
      b = other.action(id)
    assert.deepEqual([a.loop, a.durationUs, a.frames.length], [loop, durationUs, 24])
    assert.deepEqual([b.loop, b.durationUs, b.frames.length], [loop, durationUs, 24])
    const config = {
      model: 'glb',
      action: 'motion',
      file,
      clipIndex,
      frames: 24,
      size: 64,
      framing: report.framing,
    }
    const reference = await bake(config)
    assert.equal(reference.clip, clip)
    const world = await makeScene(config)
    const point = new Vector3(...config.framing.offset).project(world.camera)
    const projected = [32 * (1 + point.x), 32 * (1 - point.y)]
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(projected[i] - manifest.directions[0].origin[i]) < 1e-8)
    assert.equal(manifest.pixelsPerUnit, 64 / (world.camera.right - world.camera.left))
    const bodyY = [],
      centers = []
    let us = 0
    for (const [i, frame] of a.frames.entries()) {
      assert.deepEqual(frame.cells[0].rect.slice(2), [64, 64])
      assert.ok(!occupied.has(frame.cells[0].rect.join(',')))
      occupied.add(frame.cells[0].rect.join(','))
      assert.ok(Math.abs(frame.sourceSeconds - (reference.duration * i) / 24) < 1e-10)
      assert.ok(Number.isSafeInteger(frame.durationUs) && frame.durationUs > 0)
      assert.equal(pack.at(id, us), frame)
      us += frame.durationUs
      assert.equal(us, Math.round((durationUs * (i + 1)) / 24))
      assert.equal(pack.at(id, us - 1), frame)
      const pixels = pack.pixels(frame)
      assert.deepEqual(pixels, Buffer.from(reference.stable.frames[i].pixels.buffer))
      assert.deepEqual(pixels, other.pixels(b.frames[i]))
      assert.equal(frame.durationUs, b.frames[i].durationUs)
      assert.equal(frame.sourceSeconds, b.frames[i].sourceSeconds)
      let ySum = 0,
        count = 0
      for (let k = 0; k < 64 * 64; k++) {
        if (!pixels[k * 4 + 3]) continue
        const x = k % 64,
          y = k >> 6
        assert.ok(x > 0 && x < 63 && y > 0 && y < 63)
        ySum += y
        count++
      }
      assert.ok(count > 0)
      centers.push(ySum / count)
      world.pose(i / 24)
      const body = world.scene.getObjectByName('Body').getWorldPosition(new Vector3()).project(world.camera)
      bodyY.push(32 * (1 - body.y))
    }
    assert.equal(us, durationUs)
    if (!loop) {
      // The body descends during the roll. A fixed origin must not arrest the motion.
      assert.ok(bodyY[20] - bodyY[0] > 14)
      assert.ok(centers[8] - centers[0] > 20)
    }
  }
  const idle = pack.action('idle').frames,
    roll = pack.action('roll').frames
  assert.equal(pack.at('idle', 2083333), idle[0])
  assert.equal(pack.at('roll', 0), roll[0])
  assert.equal(pack.at('roll', 1666667), roll[23])
  assert.equal(pack.at('idle', 0), idle[0])
})
