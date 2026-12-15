import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { library, output } from '../../scripts/library/paths.js'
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
