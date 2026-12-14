import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compare } from '../../src/bake.js'
import { library as dir, reports as reportDir } from '../../scripts/library/paths.js'
const options = { model: 'glb', action: 'motion', frames: 24, size: 64, outline: false, control: false }
const load = (id) => new Uint8Array(fs.readFileSync(dir + id + '.glb')).buffer
test('a textured multi-clip character retains chroma, clip identity and source duration', async () => {
  const file = load('adventurers-mage')
  const r = await compare({ ...options, file, clipIndex: 2, frames: 12, control: true })
  assert.equal(r.clip, 'Running_A')
  assert.ok(Math.abs(r.duration - 0.8) < 0.001)
  assert.equal(r.clips[0], 'Idle')
  for (const stream of [r.a, r.b25, r.c]) {
    assert.ok(stream.frames[0].pixels.some((v) => (v & 255) !== ((v >>> 16) & 255)))
  }
  await assert.rejects(compare({ ...options, file, clipIndex: 300 }), /动画序号/)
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
