import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { bake } from '../src/bake.js'
import { sizes } from '../src/settings.js'
import { bakeCache } from '../src/pipeline/bake-cache.js'
import { outputStats } from '../src/pipeline/review.js'
import { stressInput, score, visorReference } from './fixtures/geometry-fixture.js'

const { values } = parseArgs({
  options: {
    full: { type: 'boolean' },
    frames: { type: 'string', default: '24' },
    edge: { type: 'string', default: '0' },
  },
})
const frames = Number(values.frames)
const edgeStrength = Number(values.edge)
if (![12, 24, 36, 48, 60].includes(frames)) throw Error('请选择工作台支持的帧数')
const rows = []
for (const [model, action] of [
  ['sprout', 'motion'],
  ['sprout', 'drift'],
  ['airship', 'turn'],
  ['airship', 'motion'],
  ['morph', 'motion'],
  ['sprout', 'pulse'],
  ['sprout', 'seam'],
  ['sprout', 'duet'],
  ['sprout', 'bursts'],
  ['morph', 'squash'],
]) {
  const start = performance.now()
  const clip = await bake({ model, action, size: 64, frames, edgeStrength })
  const elapsedMs = Math.round(performance.now() - start)
  const { groups, coverage } = outputStats(clip)
  rows.push({
    model,
    action,
    frames,
    edgeStrength,
    groups,
    coverage: coverage.toFixed(2),
    decision: clip.recovery.reason,
    raw: clip.raw.mean.toFixed(2),
    stable: clip.stable.mean.toFixed(2),
    visor: clip.stable.region?.mean.toFixed(2) ?? '-',
    elapsedMs,
    geometryMiB: (clip.bytes / 1048576).toFixed(2),
  })
}
console.table(rows)

// Fixed production defaults. Known hits and motion are used for scoring only.
if (values.full) {
  let checked = 0
  for (const frames of [12, 24, 36, 48, 60])
    for (const size of sizes) {
      for (const action of ['pulse', 'cheek', 'seam', 'split6', 'bursts', 'hold6', 'hold']) {
        const label = [action, frames, size].join('/')
        const r = await bake({ model: 'sprout', action, frames, size })
        const hits = [...r.diagnostic.hits].sort((a, b) => a - b)
        assert.deepEqual(r.recovery.detected, hits, label)
        assert.equal(r.review.scope, hits.length * 4 > frames ? 'clip' : 'segment', label)
        assert.equal(r.stable.region.normal, 0, label)
        assert.equal(r.stable.clipped, false, label)
        assert.ok(
          r.review.events.every((e) => e.status === 'auto'),
          label,
        )
        assert.deepEqual(
          outputStats(r).correctedFramesOneBased.sort((a, b) => a - b),
          hits.map((t) => t + 1),
          label,
        )
        checked++
      }
    }
  console.log(checked, '组尺寸、帧数和形变组合通过')
  for (const hits of [[8], [1, 2, 3, 12, 13, 14, 15]]) {
    for (let start = 0; start < 24; start++) {
      const input = await stressInput({ hits, start })
      const r = await bakeCache(input.cache, input.camera, {
        model: 'sprout',
        action: 'shift',
        size: input.n,
      })
      const actual = score(r.stable.frames, input)
      assert.equal(actual.normal, 0)
      assert.deepEqual(actual.switches, score(visorReference(input), input).switches)
    }
  }
  console.log('单次与多次形变各 24 种起点通过')
}
