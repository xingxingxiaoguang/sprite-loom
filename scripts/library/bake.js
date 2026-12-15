// npm run library -- [model-id ...] renders the same comparisons as the UI.
// Atlas row = clip index, column = frame index. Stage results independently
// so a partial run cannot pair a previous manifest with new atlas pixels.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { runBatch } from './batch.js'
import { styles, describeClip } from './presets.js'
import { frameAnimations } from '../../src/inputs/framing.js'
import { format } from '../../src/settings.js'
import { createHash } from 'node:crypto'
import { encode, decode } from 'fast-png'
import { readGLB } from '../../src/inputs/glb.js'
import { bake } from '../../src/bake.js'

import { catalog, library as dir, reports } from './paths.js'
const { size, frames } = format
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function render(entry, stage) {
  const file = new Uint8Array(readFileSync(dir + entry.id + '.glb')).buffer
  if (hash(new Uint8Array(file)) !== entry.hash) throw Error('Source changed: ' + entry.id)
  const data = await readGLB(file)
  const selections = data.animations.map((clip) => ({ clip, frames }))
  const { framing, spans } = frameAnimations(data.scene, styles[entry.kind], selections)
  const width = size * frames,
    height = size * entry.actions.length
  const atlas = new Uint32Array(width * height),
    metrics = [],
    clips = []
  for (const [clipIndex, name] of entry.actions.entries()) {
    const settings = {
      model: 'glb',
      action: 'motion',
      file,
      frames,
      size,
      outline: false,
      clipIndex,
    }
    const metadata = describeClip(entry, name, data.animations[clipIndex].duration)
    const r = await bake({ ...settings, framing, loop: metadata.loop })
    const b = r.stable
    if (r.clip !== name) throw Error(entry.id + ' invalid clip ' + name)
    clips.push(metadata)
    const unique = new Set()
    let min = Infinity,
      max = 0,
      margin = size
    for (const [i, frame] of b.frames.entries()) {
      let count = 0
      const p = frame.pixels
      for (let y = 0; y < size; y++) {
        atlas.set(p.subarray(y * size, (y + 1) * size), (clipIndex * size + y) * width + i * size)
        for (let x = 0; x < size; x++)
          if (p[y * size + x]) {
            count++
            margin = Math.min(margin, x, y, size - 1 - x, size - 1 - y)
          }
      }
      min = Math.min(min, count)
      max = Math.max(max, count)
      unique.add(hash(new Uint8Array(p.buffer)))
    }
    if (!min) throw Error(entry.id + ' empty frame in ' + name)
    const m = {
      name,
      unique: unique.size,
      margin,
      min,
      max,
      span: +((spans[clipIndex] / framing.extent) * size).toFixed(2),
      oldExtent: r.auto.extent,
      oldOffset: r.auto.offset,
      coverage: +r.coverage.toFixed(4),
      pairs: b.pairs,
      raw: +r.raw.mean.toFixed(2),
      stable: +b.mean.toFixed(2),
      changedFrames: b.frames.filter((f, i) => !f.pixels.every((v, k) => v === r.raw.frames[i].pixels[k]))
        .length,
      detection: r.recovery.reason,
      review: r.review?.events.map((e) => e.status) ?? [],
    }
    metrics.push(m)
  }
  const pixels = new Uint8Array(atlas.buffer)
  const png = encode({ data: pixels, width, height, channels: 4 })
  if (hash(decode(png).data) !== hash(pixels)) throw Error(entry.id + ' PNG mismatch')
  writeFileSync(stage + '/' + entry.id + '.png', png)
  const { id, kind, theme, ratio, displayOrder, label, hash: assetHash, sourceId, url } = entry
  return {
    entry: { id, kind, theme, ratio, displayOrder, label, sourceId, assetHash, url, framing, clips },
    report: { id, rgba: hash(pixels), metrics },
  }
}
const keys = process.argv.slice(2)
const entries = catalog.filter((e) => !keys.length || keys.includes(e.id))
if (keys.some((key) => !entries.some((e) => e.id === key))) throw Error('Unknown character')

await runBatch(import.meta.url, entries, render, (records, stage) => {
  const updated = new Map(records.map((r) => [r.entry.id, r]))
  const manifest = dir + 'index.json',
    report = reports + '/production.json'
  const previous = (path) => (keys.length && existsSync(path) ? JSON.parse(readFileSync(path)) : [])
  const old = previous(manifest),
    metrics = previous(report)
  const rows = [],
    results = []
  for (const e of catalog) {
    const rec = updated.get(e.id)
    if (rec) {
      rows.push(rec.entry)
      results.push(rec.report)
      writeFileSync(dir + e.id + '.png', readFileSync(stage + '/' + e.id + '.png'))
    } else if (old.some((o) => o.id === e.id)) {
      rows.push(old.find((o) => o.id === e.id))
      results.push(metrics.find((o) => o.id === e.id))
    }
  }
  mkdirSync(reports, { recursive: true })
  writeFileSync(report, JSON.stringify(results, null, 2) + '\n')
  writeFileSync(manifest, JSON.stringify(rows) + '\n')
  console.log(
    'OK',
    rows.length,
    rows.reduce((s, e) => s + e.clips.length, 0),
  )
})
