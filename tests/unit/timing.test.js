import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as timing from '../../src/timing.js'

const hit = { frames: 24, loop: false }
test('300 ms at 60 Hz skips displayed poses, never stretches to 400 ms', () => {
  const plan = timing.timeline(0.3, hit)
  const at = (time, repeat = false) => timing.frameAt(plan, time, repeat)
  assert.deepEqual(
    [0, 12499, 12500, 299999, 300000, 410000].map((v) => at(v)),
    [0, 0, 1, 23, 23, 23],
  )
  assert.equal(at(300000, true), 0)
  assert.equal(at(300000 * 1000 + 12500, true), 1)
  assert.deepEqual(
    [1, 16, 49, 100, 179, 200, 297, 301, 616].map((ms) => at(ms * 1000, true)),
    [0, 1, 3, 8, 14, 16, 23, 0, 1],
  )
  const frames = Array.from({ length: 19 }, (_, i) => at(Math.round((i * 1e6) / 60), true))
  assert.deepEqual(frames, [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20, 21, 22, 0])
  const preview = timing.previewRate(plan, 24)
  assert.equal(preview.durationUs, 1000000)
  assert.equal(timing.frameAt(preview, 999999, true), 23)
  assert.equal(timing.frameAt(preview, 1000000, true), 0)
  assert.equal(plan.durationUs, 300000)
})

test('pause, hidden tab, single stepping, speed and repeating preserve a pose without changing delivery', () => {
  const plan = timing.timeline(0.3, hit)
  const saved = structuredClone(plan)
  const c = timing.playhead(plan)
  c.run(true, 100)
  assert.equal(c.read(156).frame, 4)
  c.run(false, 156)
  assert.equal(c.read(3300).frame, 4)
  c.run(true, 3300)
  assert.equal(c.read(3306.5).frame, 5)
  c.seek(11, 3500)
  c.rate(timing.previewRate(plan, 24), 3500)
  assert.equal(c.read(3541).frame, 11)
  assert.equal(c.read(3542).frame, 12)
  c.rate(plan, 3542)
  c.seek(23, 3600)
  assert.deepEqual(c.read(3612.499), { frame: 23, ended: false })
  assert.deepEqual(c.read(3612.5), { frame: 23, ended: true })
  c.seek(0, 3700)
  c.repeat(true, 3700)
  assert.deepEqual(c.read(4000), { frame: 0, ended: false })
  c.repeat(false, 4113)
  assert.deepEqual(c.read(4300), { frame: 23, ended: true })
  assert.deepEqual(plan, saved)
})

test('nonuniform source and display grids are independent, bounded, and exact', () => {
  const p = timing.timeline(0.3, {
    frames: 3,
    sourceSeconds: [0.03, 0.25, 0.3],
    durationsUs: [1, 300000, 2],
    loop: false,
  })
  assert.deepEqual(p.endsUs, [1, 300001, 300003])
  assert.equal(timing.frameAt(p, 300000), 1)
  assert.equal(timing.frameAt(p, 300001), 2)
  assert.equal(timing.frameAt(p, 300003, true), 0)
  assert.deepEqual(
    timing.timeline(0.3, { frames: 3, loop: false, includeEnd: true }).sourceSeconds,
    [0, 0.15, 0.3],
  )
  for (const opt of [
    { loop: true, includeEnd: true },
    { loop: true, sourceSeconds: [0, 0.3] },
    { sourceSeconds: [0, 0.31] },
    { sourceSeconds: [0, 0] },
    { sourceSeconds: [0] },
    { durationsUs: [10, 0] },
    { durationsUs: [10, 1.1] },
    { durationsUs: [10, true] },
    { durationsUs: [Number.MAX_SAFE_INTEGER, 1] },
  ])
    assert.throws(() => timing.timeline(0.3, { frames: 2, loop: false, ...opt }))
})

test('only confirmed loops have a seam, including diagnostics, masks, reviews and comparisons', async () => {
  const { bake } = await import('../../src/bake.js')
  const { reviewPages } = await import('../../src/delivery/review.js')
  const { solveMask } = await import('../../src/pipeline/render/output.js')
  const opts = { model: 'sprout', action: 'seam', frames: 24, size: 64 }
  const clip = await bake({ ...opts, loop: false })
  const wrap = await bake({ ...opts, loop: true })
  assert.deepEqual(
    clip.review.events.map((e) => e.frames),
    [[1, 2], [24]],
  )
  assert.deepEqual(
    wrap.review.events.map((e) => e.frames),
    [[24, 1, 2]],
  )
  assert.deepEqual(
    [...reviewPages(clip)].map((p) => p.frames),
    [
      [1, 2, 3],
      [23, 24],
    ],
  )
  assert.deepEqual(
    [...reviewPages(wrap)].map((p) => p.frames),
    [[23, 24, 1, 2, 3]],
  )
  await assert.rejects(bake({ ...opts, loop: true, review: clip.review }), /不匹配/)
  for (const stream of [clip.raw, clip.stable]) {
    assert.equal(stream.pairs, 23)
    assert.equal(stream.frames[0].changed, 0)
    assert.equal(stream.region.changes[0], 0)
    assert.equal(stream.mean, stream.frames.slice(1).reduce((s, f) => s + f.changed, 0) / 23)
    assert.equal(stream.region.mean, stream.region.changes.slice(1).reduce((s, n) => s + n, 0) / 23)
  }
  assert.equal(wrap.stable.pairs, 24)
  const one = await bake({ ...opts, action: 'motion', frames: 1, loop: true })
  assert.deepEqual([one.stable.mean, one.stable.pairs], [0, 0])
  assert.equal(timing.neighbor(0, -1, 1, true), null)
  assert.equal(timing.neighbor(0, -1, 2, null), null)
  assert.deepEqual([...solveMask([0.7, 0, 0], 0.27, false)], [1, 0, 0])
  assert.deepEqual([...solveMask([0.7, 0, 0], 0.27, true)], [0, 0, 0])
})
