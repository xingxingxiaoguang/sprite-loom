// Paired motion sensitivity. Perturb the captured geometry, not the output
// pixels. The injected drift and the scoring windows never reach the fitter.
import { readFileSync, writeFileSync } from 'node:fs'
import { Worker, workerData, isMainThread } from 'node:worker_threads'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { decode } from 'fast-png'
import { makeScene } from '../../src/scene.js'
import { captureGeometry } from '../../src/cache.js'
import { fitRegions } from '../../src/rigid.js'
import { cacheRaster } from '../../src/raster.js'
import { recover } from '../../src/recovery.js'
import { proposeBursts } from '../../src/bursts.js'
import { proposeContinuity } from '../../src/continuity.js'
import { renderB2 } from '../stress-case.js'
import { library, reports as reportDir } from './paths.js'
const entries = JSON.parse(readFileSync(library + 'index.json'))
const n = 64,
  T = 24
function render(cache, camera) {
  const fit = fitRegions(cache, camera, n),
    pass = cacheRaster(cache, fit, camera, n, 4),
    raw = [],
    aligned = []
  for (let i = 0; i < T; i++) {
    pass.project(i)
    raw.push(pass.raster(false))
    aligned.push(pass.raster(true))
  }
  const normal = recover(cache, camera, n, fit, aligned)
  const more = proposeBursts(cache, camera, n, fit, normal)
  let samples = normal.samples
  if (more.event?.status === 'auto') samples = more.samples
  else if (normal.info.reason === 'isolated') {
    const p = proposeContinuity(cache, camera, n, fit, normal)
    samples = samples.slice()
    for (const e of p.events)
      if (e.status === 'auto') for (const f of e.frames) samples[f - 1] = p.samples[f - 1]
  }
  return { a: renderB2(raw, n), b: renderB2(samples, n), groups: fit.groups }
}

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
    const world = await makeScene({
      file,
      model: 'glb',
      action: 'motion',
      clipIndex,
      framing: entry.framing,
      frames: T,
      size: n,
    })
    const cache = captureGeometry(world, T)
    const original = render(cache, world.camera),
      shifted = render(drift(cache, world.camera), world.camera)
    for (const [t, f] of original.b.entries())
      for (let k = 0; k < n * n; k++) {
        if (f.pixels[k] !== pixels[(clipIndex * n + Math.floor(k / n)) * atlas.width + t * n + (k % n)])
          throw Error('Atlas mismatch ' + entry.id + ' ' + c.name)
      }
    results.push({
      name: c.name,
      tag: c.tag,
      groups: original.groups,
      a: measure(original.a, shifted.a),
      b: measure(original.b, shifted.b),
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
      A_alpha: ratio('a', 'alpha').toFixed(2),
      B_alpha: ratio('b', 'alpha').toFixed(2),
      A_rgba: ratio('a', 'rgba').toFixed(2),
      B_rgba: ratio('b', 'rgba').toFixed(2),
      cap: clips.filter((c) => c.groups === 64).length,
    })
  }
  console.table(summary)
}
