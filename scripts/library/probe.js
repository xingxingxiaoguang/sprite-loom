// Paired motion sensitivity. Perturb the captured geometry, not the output
// pixels. The injected drift and the scoring windows never reach the fitter.
import { readFileSync, writeFileSync } from 'node:fs'
import { Worker, workerData, isMainThread } from 'node:worker_threads'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { decode } from 'fast-png'
import { makeScene } from '../../src/scene.js'
import { captureGeometry } from '../../src/cache.js'
import { bakeCache } from '../../src/bake.js'
import { library, reports as reportDir } from './paths.js'
const entries = JSON.parse(readFileSync(library + 'index.json'))
const n = 64,
  T = 24
function drift(cache, camera) {
  const m = camera.matrixWorld.elements,
    pixel = (camera.right - camera.left) / n
  const positions = cache.positions.map((src, i) => {
    const points = src.slice(),
      t = (2 * Math.PI * i) / T
    const dx = 0.42 * Math.sin(t) * pixel,
      dy = 0.31 * Math.sin(2 * t) * pixel
    for (let a = 0; a < 3; a++) {
      const d = m[a] * dx + m[4 + a] * dy
      for (let k = a; k < points.length; k += 3) points[k] += d
    }
    return points
  })
  return { ...cache, positions }
}
function measure(original, changed) {
  let area = 0,
    rgba = 0,
    alpha = 0
  for (let t = 0; t < T; t++) {
    const a = original[t].pixels,
      b = changed[t].pixels
    for (let k = 0; k < a.length; k++) {
      area += Number(!!a[k])
      alpha += Number(!!a[k] !== !!b[k])
      rgba += Number(a[k] !== b[k])
    }
  }
  return { area, rgba, alpha }
}
async function probe(entry) {
  const path = library + entry.id
  const file = new Uint8Array(readFileSync(path + '.glb')).buffer
  const atlas = decode(readFileSync(path + '.png'))
  const pixels = new Uint32Array(atlas.data.buffer, atlas.data.byteOffset, atlas.width * atlas.height)
  const results = []
  for (const [clipIndex, c] of entry.clips.entries()) {
    const options = {
      file,
      model: 'glb',
      action: 'motion',
      clipIndex,
      framing: entry.framing,
      frames: T,
      size: n,
    }
    const world = await makeScene(options)
    const cache = captureGeometry(world, T)
    const original = await bakeCache(cache, world.camera, options),
      shifted = await bakeCache(drift(cache, world.camera), world.camera, options)
    for (const [t, f] of original.stable.frames.entries())
      for (let k = 0; k < n * n; k++) {
        if (f.pixels[k] !== pixels[(clipIndex * n + Math.floor(k / n)) * atlas.width + t * n + (k % n)])
          throw Error('Atlas mismatch ' + entry.id + ' ' + c.name)
      }
    results.push({
      name: c.name,
      tag: c.tag,
      groups: original.groups,
      raw: measure(original.raw.frames, shifted.raw.frames),
      stable: measure(original.stable.frames, shifted.stable.frames),
    })
  }
  return { id: entry.id, kind: entry.kind, results }
}
if (!isMainThread) {
  for (const e of workerData.roles) {
    writeFileSync(workerData.temp + '/' + e.id + '.json', JSON.stringify(await probe(e)))
    console.log(e.id)
  }
} else if (process.argv.includes('--summary')) {
  summarize(JSON.parse(readFileSync(reportDir + '/sensitivity.json')))
} else {
  const temp = mkdtempSync(tmpdir() + '/probe-')
  await Promise.all(
    Array.from(
      { length: 4 },
      (_, i) =>
        new Promise((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), {
            workerData: { temp, roles: entries.filter((_, k) => k % 4 === i) },
          })
          thread.once('error', reject)
          thread.once('exit', (code) => (code ? reject(Error('Probe failed')) : resolve()))
        }),
    ),
  )
  const rows = entries.map((e) => JSON.parse(readFileSync(temp + '/' + e.id + '.json')))
  writeFileSync(reportDir + '/sensitivity.json', JSON.stringify(rows, null, 2) + '\n')
  rmSync(temp, { recursive: true })
  summarize(rows)
}
function summarize(rows) {
  const summary = []
  const all = rows.flatMap((e) => e.results)
  const sets = [...new Set(rows.map((e) => e.kind))].map((kind) => [
    kind,
    rows.filter((e) => e.kind === kind).flatMap((e) => e.results),
  ])
  for (const tag of new Set(all.map((c) => c.tag))) sets.push([tag, all.filter((c) => c.tag === tag)])
  sets.push(['全部', all])
  for (const [kind, clips] of sets) {
    const ratio = (key, channel) =>
      (100 * clips.reduce((s, r) => s + r[key][channel], 0)) / clips.reduce((s, r) => s + r[key].area, 0)
    summary.push({
      kind,
      total: clips.length,
      raw_alpha: ratio('raw', 'alpha').toFixed(2),
      stable_alpha: ratio('stable', 'alpha').toFixed(2),
      raw_rgba: ratio('raw', 'rgba').toFixed(2),
      stable_rgba: ratio('stable', 'rgba').toFixed(2),
      cap: clips.filter((c) => c.groups === 64).length,
    })
  }
  console.table(summary)
}
