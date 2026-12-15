// npm run library -- [model-id ...] renders the same comparisons as the UI.
// Atlas row = clip index, column = frame index. Stage results independently
// so a partial run cannot pair a previous manifest with new atlas pixels.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { runBatch } from './batch.js'
import { styles, describeClip } from './presets.js'
import { planProject } from '../../src/inputs/project.js'
import { format } from '../../src/settings.js'
import { createHash } from 'node:crypto'
import { decode } from 'fast-png'
import { produce } from '../../src/produce.js'

import { catalog, library as dir, reports } from './paths.js'
const { size, frames } = format
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function render(entry, stage) {
  const file = new Uint8Array(readFileSync(dir + entry.id + '.glb')).buffer
  if (hash(new Uint8Array(file)) !== entry.hash) throw Error('Source changed: ' + entry.id)
  const start = performance.now()
  const [yaw, pitch] = styles[entry.kind]
  const clips = entry.actions.map((name) => describeClip(entry, name))
  const project = {
    size,
    direction: { id: 'main', yaw, pitch },
    layout: 'rows',
    actions: clips.map(({ name, loop }) => ({ id: name, clip: name, frames, loop })),
  }
  const plan = await planProject(project, file)
  if (!plan.ok) throw Error(entry.id + ' ' + JSON.stringify(plan.errors))
  const { framing, spans } = plan.views[0]
  const metrics = []
  const { manifest, png } = await produce(project, plan, file, (r, { clipIndex, name, duration }) => {
    if (clipIndex !== metrics.length) throw Error(entry.id + ' invalid clip order ' + name)
    clips[clipIndex].duration = duration
    const b = r.stable
    const digest = createHash('sha256')
    const unique = new Set()
    let min = Infinity,
      max = 0,
      margin = size
    for (const frame of b.frames) {
      let count = 0
      const p = frame.pixels
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++)
          if (p[y * size + x]) {
            count++
            margin = Math.min(margin, x, y, size - 1 - x, size - 1 - y)
          }
      }
      min = Math.min(min, count)
      max = Math.max(max, count)
      const pixels = new Uint8Array(p.buffer, p.byteOffset, p.byteLength)
      unique.add(hash(pixels))
      digest.update(pixels)
    }
    if (!min) throw Error(entry.id + ' empty frame in ' + name)
    const m = {
      name,
      frameHash: digest.digest('hex'),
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
  })
  const json = JSON.stringify(manifest)
  writeFileSync(stage + '/' + entry.id + '.json', json)
  writeFileSync(stage + '/' + entry.id + '.png', png)
  const { id, kind, theme, ratio, displayOrder, label, hash: assetHash, sourceId, url } = entry
  return {
    entry: {
      id,
      kind,
      theme,
      ratio,
      displayOrder,
      label,
      sourceId,
      assetHash,
      url,
      framing,
      clips,
      atlasHash: hash(png),
      manifestHash: hash(json),
    },
    report: {
      id,
      rgba: hash(decode(png).data),
      metrics,
      elapsedMs: Math.round(performance.now() - start),
      peakRSSKiB: process.resourceUsage().maxRSS,
    },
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
      for (const ext of ['.png', '.json'])
        writeFileSync(dir + e.id + ext, readFileSync(stage + '/' + e.id + ext))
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
