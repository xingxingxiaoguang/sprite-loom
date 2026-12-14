import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureSources, packSources, uniqueSources } from '../../scripts/library/sources.js'
import { catalog } from '../../scripts/library/paths.js'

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
  assert.equal(uniqueSources(catalog).length, 65)
  assert.equal(new Set(catalog.map((e) => e.id)).size, 67)
  for (const row of catalog) {
    assert.match(row.source, /^https:\/\//)
    for (const hash of [row.sourceHash, row.hash]) assert.match(hash, /^[a-f0-9]{64}$/)
  }
  assert.throws(() => uniqueSources([item, { ...item, sourceHash: 'other' }]), /Conflicting/)
  assert.throws(() => uniqueSources([{ ...item, relative: '../example.glb' }]), /Invalid/)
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
