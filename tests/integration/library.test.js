import { decode } from 'fast-png'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bakeJobs } from '../../scripts/cli/jobs.js'
import { atlasSpec } from '../../src/delivery/atlas.js'
import { unzipSync, strFromU8 } from 'fflate'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bake } from '../../src/bake.js'
import { library as dir, reports as reportDir } from '../../scripts/library/paths.js'
const options = { model: 'glb', action: 'motion', frames: 24, size: 64, outline: false }
const load = (id) => new Uint8Array(fs.readFileSync(dir + id + '.glb')).buffer
test('a textured multi-clip character retains chroma, clip identity and source duration', async () => {
  const file = load('adventurers-mage')
  const r = await bake({ ...options, file, clipIndex: 2, frames: 12 })
  assert.equal(r.clip, 'Running_A')
  assert.ok(Math.abs(r.duration - 0.8) < 0.001)
  assert.equal(r.clips[0], 'Idle')
  for (const stream of [r.raw, r.stable]) {
    assert.ok(stream.frames[0].pixels.some((v) => (v & 255) !== ((v >>> 16) & 255)))
  }
  await assert.rejects(bake({ ...options, file, clipIndex: 300 }), /动画序号/)
})

test('shipped catalogs cover movement families with real GLBs and matching atlas rows', () => {
  const library = JSON.parse(fs.readFileSync(dir + 'index.json'))
  assert.equal(new Set(library.map((r) => r.id)).size, library.length)
  assert.ok(new Set(library.map((r) => r.sourceId)).size >= 60)
  assert.deepEqual(
    library
      .filter((r) => r.ratio)
      .map((r) => r.ratio)
      .sort((a, b) => a - b),
    [2.75, 4, 6.32],
  )
  const reports = JSON.parse(fs.readFileSync(reportDir + '/production.json'))
  for (const role of library) {
    const report = reports.find((r) => r.id === role.id)
    assert.equal(report.metrics.length, role.clips.length)
    const path = dir + role.id
    const fd = fs.openSync(path + '.png', 'r')
    const h = Buffer.alloc(24)
    try {
      fs.readSync(fd, h)
    } finally {
      fs.closeSync(fd)
    }
    assert.equal(h.readUInt32BE(16), 64 * 24)
    assert.equal(h.readUInt32BE(20), 64 * role.clips.length)
    assert.ok(fs.statSync(path + '.glb').size > 0)
    assert.ok(report.metrics.every((c) => c.margin > 0 && c.min > 0 && c.unique > 1))
    if (['人形', '四足', '机甲'].includes(role.kind)) {
      for (const tag of ['待机', '行走', '跑步', '攻击']) assert.ok(role.clips.some((c) => c.tag === tag))
    }
  }
})

test('delivered ZIP uses the same render settings and atlas rows as the workbench', () => {
  const index = JSON.parse(fs.readFileSync(dir + 'index.json'))
  const files = unzipSync(fs.readFileSync(reportDir + '/spriteloom-64.zip'))
  assert.deepEqual(JSON.parse(strFromU8(files['index.json'])), index.map(atlasSpec))
  for (const entry of index) {
    const spec = JSON.parse(strFromU8(files[entry.id + '/clips.json']))
    assert.deepEqual(spec, atlasSpec(entry))
    assert.equal(spec.method, 'stable')
    assert.equal(spec.protect, true)
    assert.equal(spec.edgeStrength, 0)
    assert.deepEqual(Buffer.from(files[entry.id + '/atlas.png']), fs.readFileSync(dir + entry.id + '.png'))
  }
})

test('headless library jobs reuse the catalog camera and produce the actual atlas row', async (t) => {
  const dirOut = fs.mkdtempSync(join(tmpdir(), 'spriteloom-library-job-'))
  t.after(() => fs.rmSync(dirOut, { recursive: true, force: true }))
  const result = await bakeJobs('jobs/walk.json', join(dirOut, 'run'))
  assert.ok(result.ok)
  const { clips } = JSON.parse(fs.readFileSync(result.report))
  assert.equal(clips.length, 3)
  for (const { id, settings } of clips) {
    const atlas = decode(fs.readFileSync(dir + settings.asset + '.png'))
    const sheet = decode(fs.readFileSync(join(dirOut, 'run', id, 'sheet.png')))
    assert.equal(settings.clip, 'Walk')
    assert.ok(settings.framing)
    for (let frame = 0; frame < 24; frame++)
      for (let y = 0; y < 64; y++) {
        const a = ((64 * settings.clipIndex + y) * atlas.width + frame * 64) * 4
        const b = ((64 * Math.floor(frame / 5) + y) * sheet.width + (frame % 5) * 64) * 4
        assert.deepEqual(atlas.data.subarray(a, a + 256), sheet.data.subarray(b, b + 256))
      }
  }
})
