import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { unzipSync, zipSync } from 'fflate'
import { catalog, sourceDir, sourceZip } from './paths.js'

const curl = promisify(execFile)
const limit = 32 * 1024 * 1024
const digest = (data) => createHash('sha256').update(data).digest('hex')

// Proportion variants share the same source. Accept only paths from the recipe,
// never paths supplied by the ZIP, and never extract arbitrary archive members.
export function uniqueSources(entries) {
  const inputs = new Map()
  const files = entries.flatMap((e) => (e.motionPack ? [e, e.motionPack] : [e]))
  for (const { id, relative, source, sourceHash, sets } of files) {
    const valid = sets ? /^motions\/[\w-]+(?:\.\d+)*\.zip$/ : /^(?:[\w-]+\/)*[\w-]+\.gl(?:tf|b)$/
    if (!/^[a-z0-9_-]+$/.test(id) || !valid.test(relative)) throw Error('Invalid recipe path: ' + relative)
    const previous = inputs.get(relative)
    if (previous && (previous.sourceHash !== sourceHash || previous.source !== source))
      throw Error('Conflicting source: ' + relative)
    inputs.set(relative, { relative, source, sourceHash })
  }
  return [...inputs.values()]
}

function verify(bytes, item) {
  if (digest(bytes) !== item.sourceHash) {
    const html = bytes.subarray(0, 256).toString()
    const reason = /quota exceeded/i.test(html) ? '上游下载配额已用尽' : 'SHA-256 校验失败'
    throw Error(item.relative + ' ' + reason)
  }
  return bytes
}

function publishFile(path, bytes) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + randomUUID() + '.part'
  try {
    writeFileSync(tmp, bytes, { flag: 'wx' })
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
}

async function download({ source }) {
  const { stdout } = await curl(
    'curl',
    [
      '--disable',
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--proto',
      '=https',
      '--retry',
      '2',
      '--connect-timeout',
      '15',
      '--max-time',
      '120',
      source,
    ],
    { encoding: 'buffer', maxBuffer: limit },
  )
  return stdout
}

export async function ensureSources({
  entries = catalog,
  cache = sourceDir,
  from,
  fallbackZip,
  offline = false,
  fetchFile = download,
} = {}) {
  const files = uniqueSources(entries)
  const pending = files.filter((item) => {
    if (from) return true
    const path = join(cache, item.relative)
    return !existsSync(path) || digest(readFileSync(path)) !== item.sourceHash
  })
  if (!pending.length) return files.length
  const allowDownload = !from && !offline
  if (!from && fallbackZip && existsSync(fallbackZip)) from = fallbackZip
  const wanted = new Set(pending.map((e) => e.relative))
  const archive =
    from && statSync(from).isFile()
      ? unzipSync(readFileSync(from), {
          filter: (f) => wanted.has(f.name) && f.originalSize <= limit,
        })
      : null
  if (offline && !from) throw Error('离线缺少有效源文件：' + [...wanted].join(', '))
  async function worker() {
    while (pending.length) {
      const item = pending.shift()
      let bytes
      if (archive) {
        bytes = archive[item.relative]
        if (!bytes && allowDownload) bytes = await fetchFile(item)
      } else if (from) bytes = readFileSync(join(from, item.relative))
      else bytes = await fetchFile(item)
      if (!bytes) throw Error('源包缺少 ' + item.relative)
      publishFile(join(cache, item.relative), verify(bytes, item))
      console.log('✓', item.relative)
    }
  }
  // Stop scheduling new requests when an upstream responds with an error page.
  await Promise.all(
    Array.from({ length: Math.min(4, pending.length) }, () =>
      worker().catch((err) => {
        pending.length = 0
        throw err
      }),
    ),
  )
  return files.length
}

export function packSources(entries = catalog, cache = sourceDir, zip = sourceZip) {
  const files = {}
  for (const item of uniqueSources(entries)) {
    files[item.relative] = verify(readFileSync(join(cache, item.relative)), item)
  }
  publishFile(zip, zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) }))
  return Object.keys(files).length
}
