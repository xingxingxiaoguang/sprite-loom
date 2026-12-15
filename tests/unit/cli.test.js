import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { strFromU8, unzipSync } from 'fflate'
import { skinFixture } from '../fixtures/skin-fixture.js'
import { planProject } from '../../src/inputs/project.js'
import { bake } from '../../src/bake.js'
import { reviewBundle } from '../../src/delivery/review.js'

const cli = fileURLToPath(new URL('../../scripts/cli/spriteloom.js', import.meta.url))
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spriteloom-jobs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (args, code = 0, job) => {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      input: job && JSON.stringify(job),
    })
    assert.equal(r.status, code, r.stdout + r.stderr)
    return JSON.parse(r.stdout)
  }
  const read = (file) => readFileSync(join(dir, file))
  return { dir, run, read }
}

test('headless queue, targeted decisions, replay and browser review share the same pixels', async (t) => {
  const { dir, run, read } = scratch(t)
  assert.equal(run(['list', 'sprout']).sources[0].source, 'sample:sprout')
  const job = {
    defaults: { source: 'sample:sprout' },
    clips: [{ id: 'face', action: 'duet' }, { id: 'walk' }],
  }
  const result = run(['bake', '-', 'out'], 0, job)
  assert.equal(result.completed, 2)
  assert.deepEqual(
    result.queue.map((r) => [r.id, r.event, r.frames]),
    [['face', 2, [15, 16, 17]]],
  )
  const original = read('out/face/review.json')
  const decision = run(['decide', 'out', 'chosen', 'face:2=candidate'])
  assert.equal(decision.completed, 1)
  assert.deepEqual(decision.queue, [])
  assert.deepEqual(read('out/face/review.json'), original)
  assert.equal(existsSync(join(dir, 'chosen/walk')), false)
  const recipe = JSON.parse(read('chosen/face/review.json'))
  const clip = await bake({ model: 'sprout', action: 'duet', size: 64, frames: 24, review: recipe })
  const files = unzipSync(read('chosen/face/sequence.zip'))
  assert.deepEqual(JSON.parse(strFromU8(files['review.json'])), recipe)
  assert.deepEqual(
    JSON.parse(strFromU8(files['settings.json'])),
    JSON.parse(read('chosen/face/settings.json')),
  )
  const atlas = decode(read('chosen/face/sheet.png'))
  for (const [i, f] of clip.stable.frames.entries()) {
    const { data } = decode(files['frame-' + String(i + 1).padStart(2, '0') + '.png'])
    assert.deepEqual(data, new Uint8Array(f.pixels.buffer))
    for (let y = 0; y < 64; y++) {
      const k = ((Math.floor(i / 5) * 64 + y) * atlas.width + (i % 5) * 64) * 4
      assert.deepEqual(atlas.data.subarray(k, k + 256), data.subarray(y * 256, (y + 1) * 256))
    }
  }
  const browser = unzipSync(new Uint8Array(await reviewBundle(clip).arrayBuffer()))
  assert.deepEqual(Buffer.from(browser['event-02-01.png']), read('chosen/face/event-02-01.png'))
  run(['bake', decision.replay, 'again'])
  assert.deepEqual(read('again/face/sequence.zip'), read('chosen/face/sequence.zip'))
  run(['decide', 'chosen', 'revert', 'face:2=auto'])
  assert.deepEqual(read('revert/face/sequence.zip'), read('out/face/sequence.zip'))
})

test('job-relative GLB and named clip work, failures do not discard completed work or overwrite decisions', async (t) => {
  const { dir, run, read } = scratch(t)
  writeFileSync(join(dir, 'asset.glb'), new Uint8Array(await skinFixture({ pulse: true })))
  assert.equal(run(['inspect', 'asset.glb']).clips[0].name, 'test')
  const job = {
    clips: [
      { id: 'ok', source: 'asset.glb', clip: 'test' },
      { id: 'bad', source: 'asset.glb', clip: 'missing' },
    ],
  }
  const result = run(['bake', '-', 'out'], 1, job)
  assert.equal(result.completed, 1)
  assert.equal(result.errors[0].id, 'bad')
  assert.equal(result.warnings[0].reason, 'unknown-loop')
  assert.equal(JSON.parse(read('out/ok/settings.json')).loop, null)
  assert.equal(JSON.parse(read('out/report.json')).clips[0].metrics.silhouette.pairs, 23)
  assert.equal(JSON.parse(read('out/ok/settings.json')).clipIndex, 0)
  assert.ok(run(['bake', '-', 'out'], 1, job).error.includes('已存在'))
  const replay = JSON.parse(read('out/replay.json'))
  replay.clips[0].outline = true
  writeFileSync(join(dir, 'out/changed.json'), JSON.stringify(replay))
  assert.match(run(['bake', 'out/changed.json', 'other'], 1).errors[0].error, /不匹配/)
  for (const clips of [[{ id: '../bad' }], [{ id: 'same' }, { id: 'SAME' }]])
    run(['bake', '-', 'invalid'], 1, { clips })
  assert.equal(existsSync(join(dir, 'invalid')), false)
})

test('inner line options survive CLI export and replay, invalid colors fail per item', (t) => {
  const { run, read } = scratch(t)
  const result = run(['bake', '-', 'lines'], 1, {
    defaults: { source: 'sample:sprout', innerStrength: 80, innerCrease: 0, innerAdaptive: false },
    clips: [
      { id: 'plain', innerStrength: 0 },
      { id: 'custom', innerColor: '#321B48' },
      { id: 'invalid', innerColor: 'red' },
    ],
  })
  assert.equal(result.completed, 2)
  assert.match(result.errors[0].error, /innerColor/)
  const zip = unzipSync(read('lines/custom/sequence.zip'))
  const settings = JSON.parse(strFromU8(zip['settings.json']))
  assert.equal(settings.innerStrength, 80)
  assert.equal(settings.innerDepth, 100)
  assert.equal(settings.innerCrease, 0)
  assert.equal(settings.innerColor, '#321b48')
  assert.equal(settings.innerAdaptive, false)
  assert.notDeepEqual(read('lines/plain/sheet.png'), read('lines/custom/sheet.png'))
  run(['bake', result.replay, 'replay-lines'])
  assert.deepEqual(read('lines/custom/sequence.zip'), read('replay-lines/custom/sequence.zip'))
})

test('surface tracing works without the library, respects file paths and rejects implicit loops', async (t) => {
  const { dir, run } = scratch(t)
  const point = { frame: 1, x: 32, y: 32 }
  const manual = { source: 'sample:sprout', action: 'drift', loop: false, points: [point] }
  const r = run(['trace', '-'], 0, manual)
  assert.equal(r.space, 'raw')
  assert.equal(r.traces[0].source.pixel.votes, undefined)
  const detailed = run(['trace', '-'], 0, { ...manual, votes: true })
  assert.equal(detailed.votes, true)
  for (const p of [detailed.traces[0].source, ...detailed.traces[0].targets]) {
    const { votes } = p.pixel
    assert.equal(votes[votes.used].ranking[0].color, p.pixel.color)
    assert.deepEqual(
      votes.reference.map((v) => v.grid),
      [16, 32],
    )
    delete p.pixel.votes
  }
  assert.deepEqual(detailed.traces, r.traces)
  assert.equal(r.traces[0].source.status, 'visible')
  assert.deepEqual(
    r.traces[0].targets.map((t) => t.frame),
    [2],
  )
  writeFileSync(join(dir, 'model.glb'), new Uint8Array(await skinFixture()))
  writeFileSync(
    join(dir, 'probe.json'),
    JSON.stringify({
      source: 'model.glb',
      clip: 'test',
      loop: true,
      points: [{ ...point, y: 19 }],
      anchor: 'color',
    }),
  )
  const out = run(['trace', 'probe.json'])
  assert.equal(out.clip, 'test')
  assert.equal(out.anchor, 'color')
  assert.match(out.asset, /^[0-9a-f]{64}$/)
  const inspected = run(['inspect', 'model.glb'])
  assert.equal(inspected.sourceHash, out.asset)
  assert.deepEqual(inspected.surfaces, [])
  const scan = { source: 'model.glb', clip: 'test', loop: true, frames: 1, points: 'groups' }
  const regions = [{ id: 'shirt', material: 0, rect: [0, 0, 1, 1] }]
  const stale = { ...scan, colorGroups: { sourceHash: 'old', regions } }
  assert.match(run(['trace', '-'], 1, stale).error, /sourceHash/)
  writeFileSync(join(dir, 'groups.json'), JSON.stringify({ sourceHash: out.asset, regions }))
  assert.match(run(['trace', '-'], 1, { ...scan, colorGroups: 'groups.json' }).error, /贴图/)
  assert.deepEqual(
    out.traces[0].targets.map((t) => t.frame),
    [24, 2],
  )
  for (const [extra, reason] of [
    [{ loop: undefined }, /loop/],
    [{ space: 'auto' }, /space/],
    [{ points: 'flashes' }, /aligned/],
    [{ outline: true }, /outline/],
    [{ anchor: 'other' }, /anchor/],
    [{ votes: 1 }, /votes/],
  ]) {
    assert.match(run(['trace', '-'], 1, { ...manual, ...extra }).error, reason)
  }
})

test('file tasks, traces and ZIP share authored times including one-pose actions', async (t) => {
  const { dir, run, read } = scratch(t)
  writeFileSync(join(dir, 'actor.glb'), new Uint8Array(await skinFixture()))
  const input = { source: 'actor.glb', clip: 0, frames: 3, loop: false, includeEnd: true }
  const durationsUs = [400000, 550000, 125000]
  const job = { clips: [{ ...input, id: 'held', durationsUs }] }
  const result = run(['bake', '-', 'out'], 0, job)
  assert.equal(result.completed, 1)
  const settings = JSON.parse(read('out/held/settings.json'))
  assert.deepEqual(settings.durationsUs, durationsUs)
  assert.equal(settings.durationUs, 1075000)
  assert.deepEqual(settings.sourceSeconds, [0, settings.duration / 2, settings.duration])
  // Aim at the upper skinned sphere, above the gap between the two parts.
  const points = [{ frame: 1, x: 32, y: 21 }]
  const trace = run(['trace', '-'], 0, { ...input, points })
  const reference = await planProject(
    { actions: [{ id: 'held', clip: 0, loop: false, includeEnd: true, frames: 3, durationsUs }] },
    new Uint8Array(read('actor.glb')).buffer,
  )
  assert.deepEqual(trace.framing, reference.views[0].framing)
  const locked = { ...input, points, framing: reference.framing }
  assert.deepEqual(run(['trace', '-'], 0, locked).traces, trace.traces)
  for (const patch of [{ size: 32 }, { sourceHash: 'changed' }]) {
    const framing = { ...reference.framing, ...patch }
    assert.match(run(['trace', '-'], 1, { ...locked, framing }).error, /sourceHash.*size/)
  }
  assert.equal(trace.traces[0].source.status, 'visible')
  assert.deepEqual(trace.sourceSeconds, settings.sourceSeconds)
  assert.deepEqual(
    trace.traces[0].targets.map((t) => t.frame),
    [2],
  )
  const solo = run(['trace', '-'], 0, { ...input, frames: 1, points })
  assert.deepEqual(solo.traces[0].targets, [])
  run(['bake', result.replay, 'again'])
  assert.deepEqual(read('out/held/sequence.zip'), read('again/held/sequence.zip'))
})
