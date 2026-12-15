import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { library, output } from '../../scripts/library/paths.js'
import { eyePositions } from '../fixtures/eye-positions.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet, readActionData } from '../fixtures/read-action-set.js'
import example from '../../jobs/details.json' with { type: 'json' }

import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
// The test selects source regions only after the ordinary scan. No labels
// or expected results are available to the renderer or candidate search.
test('a source priority follows motion and direction without changing any other atlas pixel', (t) => {
  const catalog = JSON.parse(readFileSync(join(library, 'index.json')))
  const cases = [
    ['womgl-formal', null, ['0/1/1', '0/1/3'], [24, 24, 17, 4]],
    ['womgl-adventurer', 'Walk', ['2/2/0'], [21]],
    ['mengl-farmer', 'Walk', ['2/4/1'], [21]],
    ['misc-chef-male', 'Walk', ['0/0/9'], [24]],
    ['animals-fox', 'Walk', ['0/2/1'], [17]],
    ['adventurers-mage', 'Walking_A', ['5/0/3/192512'], [24]],
    ['shipsgl-striker', 'Hover', ['0/0/24/357059'], [19]],
  ]
  for (const [id, clip, keys, changed] of cases) {
    const { run, revise, detach } = projectRun(t, output)
    const e = catalog.find((e) => e.id === id)
    const { yaw, pitch } = e.framing
    const job = clip
      ? {
          source: 'library:' + id,
          direction: { id: 'main', yaw, pitch },
          framing: { ...e.framing, size: 64, sourceHash: e.assetHash },
          actions: [{ id: clip, clip, loop: e.clips.find((c) => c.name === clip).loop }],
          details: 'scan',
        }
      : example
    const scan = run(['-', 'scan'], job)
    const suggestions = scan.details.slice(0, 2).flatMap((d) => d.suggestions)
    const pins = keys.map((key) => {
      const item = suggestions.find((s) => s.pin.detail === key)
      assert.ok(item, id + ' ' + key)
      return { ...item.pin, weight: 16 }
    })
    const details = { sourceHash: scan.framing.sourceHash, pins }
    const report = revise('scan', { type: 'details', details }, 'marked')
    assert.deepEqual(
      report.details.map((d) => d.changed.filter(Boolean).length),
      changed,
      id,
    )
    const book = readActionData(
      JSON.parse(readFileSync(library + id + '.json')),
      readFileSync(library + id + '.png'),
    )
    const plain = readActionSet(detach('scan')),
      marked = readActionSet(detach('marked'))
    assert.deepEqual(plain.manifest, marked.manifest)
    for (const result of report.details) {
      const frames = plain.action(result.id).frames
      for (const [i, f] of frames.entries()) {
        const expected = plain.pixels(f)
        assert.deepEqual(expected, book.pixels(book.action(result.id).frames[i]))
        for (const edit of result.edits[i]) {
          const k = 4 * (edit.y * 64 + edit.x)
          assert.ok(keys.includes(edit.detail))
          assert.ok(edit.hits * 16 > edit.visible - edit.hits)
          assert.equal(expected[k + 3], 255)
          assert.equal('#' + expected.toString('hex', k, k + 3), edit.before)
          expected.write(edit.after.slice(1), k, 'hex')
        }
        assert.deepEqual(marked.pixels(f), expected, id + ' ' + result.id + ' ' + i)
      }
    }
    if (!clip) {
      const front = run(['-', 'front'], {
        ...job,
        details,
        actions: job.actions.slice(0, 1),
        direction: { ...job.direction, yaw: 0 },
        framing: { ...job.framing, yaw: 0 },
      })
      assert.deepEqual(front.details[0].changed, Array(24).fill(2))
    }
  }
})

// A representative face may be a brow while the exact color came from an
// eye in the same primitive. Count actual votes, not the anchor triangle.
test('more samples alone cannot retain the visible dots at catalog size', async () => {
  for (const [n, S] of [
    [64, 4],
    [64, 8],
    [96, 4],
  ]) {
    for (const clip of ['Idle', 'Walk']) {
      const { options } = await resolveInput({ source: 'library:womgl-formal', clip }, process.cwd())
      const world = await makeScene({ ...options, size: n, frames: 24, details: 'scan' })
      const cache = captureGeometry(world, 24),
        pass = cacheRaster(cache, fitRegions(cache, world.camera, n), world.camera, n, S)
      const { primitive } = primitiveMap(cache)
      let visible = 0,
        shown = 0
      for (let t = 0; t < 24; t++) {
        pass.project(t)
        pass.raster(true, ({ sample, grid }) => {
          let any = false,
            win = false
          for (let i = 0; i < grid.faces.length; i++) {
            if (!grid.faces[i]) continue
            const id = grid.tags[i]
            if (!id.startsWith('0/1/')) continue
            const q = Math.floor(i / (n * S * S)) * n + (Math.floor(i / S) % n)
            const eye = ['0/1/1', '0/1/3'].includes(id)
            if (eye) any = true
            if (
              eye &&
              sample.cover[q] >= 0.5 &&
              primitive[grid.faces[i]] === primitive[sample.face[q]] &&
              grid.rgba[i] === sample.color[q]
            )
              win = true
          }
          visible += any
          shown += win
        })
      }
      assert.equal(visible, 24)
      assert.equal(shown, n === 64 ? 0 : 22, clip + ' ' + n + ' ' + S)
    }
  }
})

test('a fixed Wave pose crosses the weight threshold without losing visible eye samples', async () => {
  const probe = await eyePositions('womgl-formal', 'Wave')
  for (const dx of [-0.125, 0, 0.125])
    for (const dy of [-0.125, 0, 0.125]) {
      const render = probe(dx, dy)
      for (let t = 8; t <= 16; t++) {
        const { counts, low, high } = render(t)
        const gap = t >= 9 && t <= 15
        assert.equal(counts[0], gap ? 11 : 12)
        assert.equal(low.status[0], dx < 0 ? 'kept' : gap && dx === 0 ? 'weight' : 'changed')
        assert.equal(high.status[0], dx < 0 ? 'kept' : 'changed')
        if (dx >= 0) {
          const { x, y, hits, visible } = high.edits[0]
          assert.deepEqual([x, y], [40, 12])
          assert.equal(17 * hits - visible, (gap ? -13 : 4) + (dx > 0 ? 68 : 0))
        }
      }
    }
})

test('view and free space limit paired marks even at maximum weight', async () => {
  // Per actor: Idle and Walk [available pairs, actual pairs, single A, single B].
  for (const [actor, expected, frontPairs] of [
    [
      'womgl-formal',
      [
        [0, 0, 24, 0],
        [7, 4, 24, 4],
      ],
      48,
    ],
    [
      'womgl-casual',
      [
        [0, 0, 24, 24],
        [8, 8, 24, 9],
      ],
      48,
    ],
    [
      'mengl-king',
      [
        [24, 2, 11, 24],
        [2, 2, 2, 24],
      ],
      45,
    ],
  ]) {
    let frontCount = 0
    for (const [i, clip] of ['Idle', 'Walk'].entries())
      for (const front of [false, true]) {
        const render = (await eyePositions(actor, clip, front))()
        const rows = Array.from({ length: 24 }, (_, t) => render(t))
        const count = (predicate) => rows.filter(predicate).length
        assert.ok(
          rows.every((r) => r.counts.every(Boolean) && r.both16 === r.both64 && (!r.both64 || r.possible)),
        )
        if (front) frontCount += count((r) => r.both16)
        else
          assert.deepEqual(
            [
              count((r) => r.possible),
              count((r) => r.both64),
              count((r) => r.singles[0]),
              count((r) => r.singles[1]),
            ],
            expected[i],
            actor + ' ' + clip,
          )
      }
    assert.equal(frontCount, frontPairs)
  }
})
