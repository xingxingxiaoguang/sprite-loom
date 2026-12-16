// Read back an ordinary game package. Save experimental edits separately.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { readActionSet } from './read-action-set.js'
import { project, verify, eyeWinners } from './stroke-project.js'
import { eyePlate, composeEyes } from './eye-pairs.js'
import { comparePairs } from './eye-elastic.js'
import { visibleRuns } from './model-strokes.js'
import { contactPass } from './contact.js'
import { inkSource, inkRun, readEdges, edgeBounds } from './surface-ink.js'

const n = 128
// Existing source annotations in eye-study.js, left/right in screen order.
const cases = {
  pilot: [
    ['mengl-adventurer', '探险家', 'HitRecieve', ['2/3/1', '2/3/0', '2/1/1', '2/1/0', '2/0/0']],
    ['mengl-punk', '朋克青年', 'HitRecieve', ['2/1/1', '2/1/0', '2/2/1', '2/2/0', '2/0/0']],
  ],
  check: [
    ['mengl-casual-hoodie', '连帽青年', 'HitRecieve', ['2/2/1', '2/2/0', '2/1/1', '2/1/0', '2/0/0']],
    ['womgl-casual', '休闲女孩', 'HitRecieve', ['2/2/1', '2/2/0', '2/1/1', '2/1/0', '2/0/0']],
  ],
}
const group = process.argv[2] ?? 'pilot'
if (!Object.hasOwn(cases, group) && group !== 'known') throw Error('Expected pilot, check or known')
mkdirSync('assets/runs', { recursive: true })
const root = mkdtempSync('assets/runs/surface-ink-')
console.log(root)

async function study([name, label, clip, tags]) {
  const dir = root + '/' + name
  const job = project(name, ['pose'], dir, { pose: clip })
  const pack = readActionSet(dir + '/game')
  const action = pack.action('pose')
  const { options } = await resolveInput({ source: job.source, clip }, process.cwd())
  const w = await makeScene({
    ...options,
    size: n,
    frames: 24,
    loop: false,
    details: 'scan',
    framing: job.framing,
  })
  assert.equal(action.frames.length, 24)
  const cache = captureGeometry(w, 24),
    fit = fitRegions(cache, w.camera, n)
  const eyes = tags.slice(0, 2),
    support = tags[4],
    permitted = [...eyes, support]
  const { primitive } = primitiveMap(cache)
  const contact = contactPass(cache, fit, w.camera, n, eyes, support)
  const plate = eyePlate(cache, fit, w.camera, n, permitted, { keepOutline: true })
  const raw = cacheRaster({ ...cache, details: null }, null, w.camera, n, 4)
  const source = inkSource(cache, eyes, n)
  const samples = [],
    records = [],
    rgba = []
  for (const [t, f] of action.frames.entries()) {
    const image = pack.pixels(f)
    const pixels = Uint32Array.from({ length: n * n }, (_, i) => image.readUInt32LE(i * 4))
    rgba.push(image.toString('base64'))
    raw.project(t)
    raw.raster(false, (obs) => records.push({ ...source.measure(obs), pixels, durationUs: f.durationUs }))
    contact(t, ({ base, local }) => {
      const s = base.automatic
      for (let i = 0; i < n * n; i++) assert.equal(pixels[i], s.cover[i] >= 0.5 ? s.color[i] : 0)
      const r = plate(t, base, local.grid)
      samples.push(r)
      Object.assign(records[t], { anchors: r.anchors, visible: r.visible, fixed: r.fixed, reason: r.reason })
    })
  }
  // Reuse the frozen positional solver. Do not pass it either raw evidence or brow IDs.
  const rows = composeEyes(samples, n, { follow: true, positionFirst: true, centerFallback: true })
  for (const r of rows) r.center = r.joint
  comparePairs(samples, rows, n)
  for (const [t, row] of rows.entries()) records[t].shared = row.shared
  for (const { start, end } of visibleRuns(samples)) {
    const run = records.slice(start, end)
    const result = inkRun(run, source.colors)
    for (const [i, r] of run.entries()) {
      r.interval = [start + 1, end]
      r.support = result.support
      r.ink = result.draws[i]
    }
  }
  // Independent output checks. The original game pixels and the eye masks
  // from the ordinary fitted view determine the evaluation edges.
  const fitted = cacheRaster({ ...cache, details: null }, fit, w.camera, n, 4)
  for (const [t, r] of records.entries()) {
    if (!r.shared) continue
    fitted.project(t)
    fitted.raster(true, (obs) => {
      const brows = eyeWinners(obs, primitive, tags[2], tags[3]).flat()
      const image = pack.pixels(action.frames[t])
      for (const key of ['shared', 'ink']) {
        const draw = r[key]
        if (!draw) continue
        verify(draw, image, obs, primitive, permitted)
        assert.ok(draw.cells.every((q) => !brows.includes(q)))
        const changed = new Map(draw.edits)
        draw.colors = draw.cells.map((q) => changed.get(q) ?? r.pixels[q])
        draw.edges = readEdges(r.pixels, draw, n, brows)
      }
      if (!r.ink) return
      const s = new Map(r.shared.edits),
        d = new Map(r.ink.edits)
      for (const q of new Set([...s.keys(), ...d.keys()])) {
        if ((s.get(q) ?? r.pixels[q]) === (d.get(q) ?? r.pixels[q])) continue
        assert.ok(r.shared.cells.includes(q) && !r.fixed?.includes(q))
        assert.ok(samples[t].choices[r.shared.cells.indexOf(q)].some((p) => p.y * n + p.x === q))
      }
    })
  }
  for (const { start, end } of visibleRuns(samples)) {
    const first = records[start]
    if (first.ink && first.shared?.via)
      first.bounds = edgeBounds(samples.slice(start, end), records.slice(start, end), source.colors, n)
  }
  const frames = records.map(({ pixels, ...r }) => r)
  const result = { name, label, clip, hash: job.framing.sourceHash, frames }
  writeFileSync(dir + '/ink.json', JSON.stringify(result))
  return { ...result, rgba }
}

function summary({ name, frames }) {
  const drawn = frames.filter((f) => f.ink)
  const touches = drawn.filter((f) => f.ink.edges.some((e) => e.brow))
  const before = drawn.flatMap((f) => f.shared.edges)
  const after = drawn.flatMap((f) => f.ink.edges)
  assert.deepEqual(
    before.map((e) => [e.q, e.p, e.other]),
    after.map((e) => [e.q, e.p, e.other]),
  )
  const drops = after.filter((e, i) => Math.abs(e.light) < Math.abs(before[i].light))
  const result = { name, frames: frames.length, drawn: drawn.length }
  for (const key of ['representative', 'samples', 'area']) {
    result[key] = frames.filter((f) => f[key].every((x) => x > 1e-8)).length
    result[key + 'InRuns'] = drawn.filter((f) => f.support[key]).length
  }
  result.contacts = touches.length
  result.browEdges = after.filter((e) => e.brow).length
  result.weakerBrow = drops.filter((e) => e.brow).length
  result.weakerOther = drops.length - result.weakerBrow
  for (const key of ['shared', 'ink']) {
    const bounds = frames.flatMap((f) => (f.bounds ? [f.bounds[key]] : []))
    let changes = 0
    for (const [i, r] of frames.entries()) {
      if (!r.ink || !frames[i - 1]?.ink) continue
      changes += r[key].colors.filter((color, j) => color !== frames[i - 1][key].colors[j]).length
    }
    result[key] = {
      changes,
      distinct: touches.filter((f) => f[key].edges.filter((e) => e.brow).every((e) => e.light >= 0.1)).length,
      weak: bounds.reduce((s, r) => s + r.actual, 0),
      minimum: bounds.reduce((s, r) => s + r.minimum, 0),
      blocked: bounds.flatMap((r) => r.blocked),
    }
  }
  return result
}

const clips = []
for (const [key, items] of Object.entries(cases))
  if (group === 'known' || key === group) for (const item of items) clips.push(await study(item))
const template = readFileSync(new URL('./surface-ink.html', import.meta.url), 'utf8')
const report = clips.map(summary)
writeFileSync(root + '/summary.json', JSON.stringify(report, null, 2))
for (const item of report) console.log(JSON.stringify(item))
writeFileSync(
  root + '/review.html',
  template.replace('[] /*CLIPS*/', () => JSON.stringify(clips).replaceAll('<', '\\u003c')),
)
