import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureSources, packSources, uniqueSources } from '../../scripts/library/sources.js'
import { catalog } from '../../scripts/library/paths.js'
import { describeClip } from '../../scripts/library/presets.js'

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spriteloom-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const data = Buffer.from('unit test')
const item = {
  relative: 'pack/example.glb',
  id: 'example',
  source: 'https://example.invalid/test.glb',
  sourceHash: createHash('sha256').update(data).digest('hex'),
}

test('recipe has pinned, unambiguous sources and output IDs without model files', () => {
  const files = uniqueSources(catalog)
  assert.equal(files.length, 147)
  assert.equal(files.filter((f) => f.relative.endsWith('.zip')).length, 1)
  assert.equal(new Set(catalog.map((e) => e.sourceId)).size, 146)
  assert.equal(new Set(catalog.map((e) => e.id)).size, catalog.length)
  assert.equal(catalog.length, 148)
  assert.equal(catalog.reduce((sum, e) => sum + e.actions.length, 0), 1998)
  for (const row of files) {
    assert.match(row.source, /^https:\/\//)
    assert.match(row.sourceHash, /^[a-f0-9]{64}$/)
  }
  for (const row of catalog) {
    assert.match(row.hash, /^[a-f0-9]{64}$/)
    assert.equal(new Set(row.actions).size, row.actions.length)
    for (const name of row.actions) assert.ok(describeClip(row, name, 1).label)
  }
  assert.throws(() => uniqueSources([item, { ...item, sourceHash: 'other' }]), /Conflicting/)
  assert.throws(() => uniqueSources([{ ...item, relative: '../example.glb' }]), /Invalid/)
})

test('a shared motion ZIP is pinned once, even with partial local caches', async (t) => {
  const cache = scratch(t)
  const pack = { ...item, id: 'medium', relative: 'motions/free-1.1.zip', sets: [] }
  const entries = [{ ...item, motionPack: pack }, { ...item, id: 'other', motionPack: pack }]
  assert.equal(uniqueSources(entries).length, 2)
  assert.throws(() => uniqueSources([{ ...item, motionPack: { ...pack, relative: '../bad.zip' } }]))
  const zip = join(cache, 'partial.zip')
  await ensureSources({ entries: [item], cache, fetchFile: async () => data })
  packSources([item], cache, zip)
  const requested = []
  const fetchFile = async (file) => {
    requested.push(file.relative)
    return data
  }
  const args = { entries, cache, fallbackZip: zip, fetchFile }
  await assert.rejects(ensureSources({ ...args, offline: true }), /缺少/)
  await assert.rejects(ensureSources({ ...args, from: zip }), /缺少/)
  assert.deepEqual(requested, [])
  await ensureSources(args)
  assert.deepEqual(requested, [pack.relative])
  assert.equal(packSources(entries, cache, zip), 2)
  await ensureSources({ entries, cache: scratch(t), from: zip, offline: true })
})

test('variants download once, then use verified offline cache or a portable source ZIP', async (t) => {
  const cache = scratch(t),
    copy = scratch(t),
    zip = join(cache, 'source.zip')
  const entries = [item, { ...item, id: 'variant' }]
  let requests = 0
  const fetchFile = async () => {
    requests++
    return data
  }
  await ensureSources({ cache, entries, fetchFile })
  await ensureSources({ cache, entries, fetchFile })
  assert.equal(requests, 1)
  assert.equal(packSources(entries, cache, zip), 1)
  await ensureSources({ cache: copy, entries, offline: true, from: zip })
  assert.deepEqual(readFileSync(join(copy, item.relative)), data)
  writeFileSync(join(copy, item.relative), 'corrupt')
  await ensureSources({ cache: copy, entries, offline: true, fallbackZip: zip })
  assert.deepEqual(readFileSync(join(copy, item.relative)), data)
  await ensureSources({ cache: copy, entries, offline: true, fallbackZip: join(copy, 'absent.zip') })
  await assert.rejects(
    ensureSources({ cache: copy, entries: [{ ...item, relative: 'missing.glb' }], from: zip }),
    /缺少/,
  )
})

test('offline and invalid downloads fail before corrupt input can be used', async (t) => {
  const cache = scratch(t),
    entries = [item]
  await assert.rejects(ensureSources({ cache, entries, offline: true }), /离线/)
  await assert.rejects(
    ensureSources({ cache, entries, fetchFile: async () => Buffer.from('<html>Quota exceeded') }),
    /配额/,
  )
  const from = scratch(t)
  writeFileSync(join(from, 'bad.glb'), data)
  await assert.rejects(
    ensureSources({ cache, entries: [{ ...item, relative: 'bad.glb', sourceHash: 'bad' }], from }),
    /SHA-256/,
  )
})
