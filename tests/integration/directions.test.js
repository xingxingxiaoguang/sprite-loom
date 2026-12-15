import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AnimationMixer, Vector3 } from 'three'
import { readGLB } from '../../src/inputs/glb.js'
import { library, output } from '../../scripts/library/paths.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import fox from '../../jobs/fox.json' with { type: 'json' }
import flight from '../../jobs/flight.json' with { type: 'json' }

// Independently project world-space points through the delivered camera axes.
function project({ yaw, pitch, origin: [u, v] }, scale, [x, y, z]) {
  return [
    u + scale * (x * Math.cos(yaw) - z * Math.sin(yaw)),
    v + scale * ((x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(pitch) - y * Math.cos(pitch)),
  ]
}

test('a renamed fox and its catalog reference deliver identical pixels in grid and cropped layouts', async (t) => {
  const { run, dir, detach } = projectRun(t, output)
  const path = join(dir, 'actor.glb')
  copyFileSync(join(library, 'animals-fox.glb'), path)
  const a = run(['-', 'trim'], fox)
  const b = run(['-', 'grid'], { ...fox, source: path, layout: 'grid' })
  assert.deepEqual(a.views, b.views)
  assert.deepEqual(a.queue, [])
  assert.deepEqual(a.warnings, [])
  const [pack, grid] = ['trim', 'grid'].map((k) => readActionSet(detach(k)))
  const { directions, pivot, pixelsPerUnit: scale } = pack.manifest
  assert.deepEqual(grid.manifest.directions, directions)
  assert.deepEqual(grid.manifest.pivot, pivot)
  assert.equal(grid.manifest.pixelsPerUnit, scale)
  const { scene, animations } = await readGLB(new Uint8Array(readFileSync(path)).buffer)
  const mixer = new AnimationMixer(scene)
  let support = 0,
    swing = 0,
    tips = 0
  for (const [index, action] of pack.manifest.actions.entries()) {
    const other = grid.action(action.id)
    assert.equal(action.durationUs, other.durationUs)
    const track = mixer.clipAction(animations[index]).play()
    for (const [i, f] of action.frames.entries()) {
      assert.equal(f.sourceSeconds, (animations[index].duration * i) / 24)
      assert.equal(f.durationUs, other.frames[i].durationUs)
      mixer.setTime(f.sourceSeconds)
      const joints = ['FFL', 'FFR', 'FFBL', 'FFBR', 'Tail8'].map((name) =>
        scene.getObjectByName(name).getWorldPosition(new Vector3()).toArray(),
      )
      if (index === 1 && (i === 6 || i === 18)) {
        const leftUp = joints[0][1] > joints[1][1]
        assert.equal(leftUp, i === 18)
      }
      for (const direction of directions) {
        const data = pack.pixels(f, direction.id)
        assert.deepEqual(data, grid.pixels(other.frames[i], direction.id))
        for (const [j, joint] of joints.entries()) {
          const [u, v] = project(direction, scale, joint)
          const at = 4 * (Math.floor(v) * 64 + Math.floor(u))
          assert.equal(data[at + 3], 255)
          if (j !== 4) {
            if (joint[1] <= 0.08) support++
            else swing++
            continue
          }
          // A bone can lie behind the body. Look for a light, near-neutral
          // marking nearby, not a prescribed exact color at its projection.
          let tip = false
          for (let y = Math.floor(v) - 2; y <= Math.floor(v) + 2; y++)
            for (let x = Math.floor(u) - 2; x <= Math.floor(u) + 2; x++) {
              if (Math.hypot(x + 0.5 - u, y + 0.5 - v) > 2.5) continue
              const k = 4 * (y * 64 + x),
                [r, g, b] = data.subarray(k, k + 3)
              if (g > 70 && Math.max(r, g, b) - Math.min(r, g, b) < 42) tip = true
            }
          if (tip) tips++
        }
      }
    }
    track.stop()
  }
  assert.deepEqual([support, swing, tips], [600, 168, 192])
})

test('a flying pivot stays put while the projected origin moves, including after locking', (t) => {
  const { run, dir, detach } = projectRun(t, output)
  const preview = run(['-'], flight)
  const locked = run(['-', 'ship'], { ...flight, framing: preview.framing })
  assert.deepEqual(locked.views, preview.views)
  assert.deepEqual(locked.queue, [])
  assert.deepEqual(locked.warnings, [])
  const pack = readActionSet(detach('ship'))
  const { directions, pivot, pixelsPerUnit } = pack.manifest
  assert.equal(new Set(directions.map((d) => d.origin.join(','))).size, 4)
  for (const d of directions) {
    const projected = project(d, pixelsPerUnit, flight.pivot)
    assert.ok(projected.every((v, i) => Math.abs(v - pivot.canvas[i]) < 1e-9))
    for (const action of pack.manifest.actions) {
      const frames = action.frames
      assert.equal(pack.at(action.id, action.durationUs), frames[0])
      for (const frame of frames) assert.ok(pack.pixels(frame, d.id).some((n) => n))
    }
  }
})
