import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { output } from '../../scripts/library/paths.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'
import job from '../../jobs/palette.json' with { type: 'json' }

// Audit every visible cell, including contributors other than the anchor.
// Capture the raw source tags with empty tables so conflicts can be counted
// without ever publishing an arbitrarily recolored frame.
async function audit(clip, framing, game, edit) {
  const { options } = await resolveInput({ source: job.source, clip }, process.cwd())
  const world = await makeScene({ ...options, framing, palette: job.palette, frames: 24 })
  const cache = captureGeometry(world, 24)
  for (const layout of cache.layouts) for (const batch of layout.batches) batch.display?.clear()
  const p = cacheRaster(cache, fitRegions(cache, world.camera, 64), world.camera, 64, 4)
  const { primitive } = primitiveMap(cache)
  const stats = { visible: 0, matches: 0, mixed: 0, tied: 0, anchor: 0, changed: 0 }
  for (const [t, frame] of game.action(clip).frames.entries()) {
    p.project(t)
    const before = game.pixels(frame)
    const after = edit?.pixels(frame)
    p.raster(true, ({ sample: { color, face, cover }, grid, details, refined }) => {
      for (let q = 0; q < 4096; q++) {
        const expected = cover[q] >= 0.5 ? color[q] : 0
        assert.equal(before.readUInt32LE(4 * q), expected)
        const changed = after && after.readUInt32LE(4 * q) !== expected
        if (!expected) {
          assert.ok(!changed)
          continue
        }
        stats.visible++
        const x = q % 64,
          y = q >> 6
        const hits = []
        for (const n of [refined?.[q], 4]) {
          if (!n) continue
          const g = details[n] || grid
          for (let j = 0; j < n; j++)
            for (let i = 0; i < n; i++) {
              const k = (y * n + j) * n * 64 + x * n + i
              if (primitive[g.faces[k]] === primitive[face[q]] && g.rgba[k] === color[q])
                hits.push({
                  distance: (2 * i + 1 - n) ** 2 + (2 * j + 1 - n) ** 2,
                  target: g.sources[k] === 0x544f7e,
                  band: g.bands[k],
                })
            }
          if (hits.length) break
        }
        hits.sort((a, b) => a.distance - b.distance)
        const first = hits[0]
        if (hits.some((h) => h.target)) stats.matches++
        if (hits.some((h) => h.target !== first.target)) stats.mixed++
        if (hits.some((h) => h.target !== first.target && h.distance === first.distance)) stats.tied++
        if (first.target) stats.anchor++
        if (after) {
          assert.equal(changed, first.target)
          if (changed) {
            stats.changed++
            const rgb = ['7f3417', 'bb5027', 'f26a35', 'ff7e40'][first.band]
            assert.equal(after.toString('hex', 4 * q, 4 * q + 4), rgb + 'ff')
          }
        }
      }
    })
  }
  console.log(clip, stats)
  return stats
}

test('the development pair is isolated but the new view defeats exact texel selection', async (t) => {
  const { run, dir, detach } = projectRun(t, output)
  const { palette, framing, ...base } = job
  const holdout = {
    ...base,
    direction: { ...job.direction, yaw: job.direction.yaw + Math.PI / 2 },
    actions: ['Running_A', 'Spellcast_Long'].map((clip, i) => ({ id: clip, clip, loop: !i })),
  }
  const before = run(['-', 'before'], { ...base, framing })
  const after = run(['-', 'after'], job)
  assert.deepEqual(before.views, after.views)
  const original = readActionSet(detach('before')),
    edited = readActionSet(detach('after'))
  assert.deepEqual(original.manifest, edited.manifest)
  for (const { clip } of job.actions) {
    const result = await audit(clip, before.views[0].framing, original, edited)
    assert.equal(result.mixed, 0)
    assert.equal(result.changed, clip === 'Idle' ? 98 : 110)
  }
  const report = run(['-', 'holdout'], holdout)
  const game = readActionSet(detach('holdout'))
  const rejection = run(['-', 'rejected'], { ...holdout, palette }, 1)
  assert.match(rejection.error, /Running_A.*配色来源冲突/)
  assert.ok(!existsSync(join(dir, 'rejected')))
  for (const { clip } of holdout.actions) {
    const result = await audit(clip, report.views[0].framing, game)
    assert.equal(result.mixed, clip === 'Running_A' ? 225 : 136)
  }
})
