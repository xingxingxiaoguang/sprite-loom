import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { library } from '../../scripts/library/paths.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { detectPulses, decisionScope, fitOrdinaryPoses } from '../../src/pipeline/motion/recovery.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { playbackTimeline } from '../../src/timing.js'
import { frameSheet } from '../../src/delivery/images.js'
import { readGame } from '../../src/delivery/reader.js'
import { readActionSet, readActionData } from './read-action-set.js'
const n = 64,
  count = 24
export async function study(id, clip, pack, evidence, analyze) {
  const action = pack.action(clip)
  if (!action) throw Error(id + ' 未找到成品动作 ' + clip)
  const { options, entry } = await resolveInput({ source: 'library:' + id, clip }, process.cwd())
  const world = await makeScene({ ...options, frames: count, size: n })
  const timeline = playbackTimeline(action)
  assert.deepEqual(timeline.endsUs, world.timeline.endsUs)
  assert.equal(timeline.loop, world.timeline.loop)
  assert.deepEqual(
    action.frames.map((f) => f.sourceSeconds),
    world.timeline.sourceSeconds,
  )
  assert.equal(pack.manifest.size, n)
  assert.equal(action.frames.length, count)
  const cache = captureGeometry(world, count)
  const fit = fitRegions(cache, world.camera, n)
  const pass = cacheRaster(cache, fit, world.camera, n, 4)
  // Replay the same ordinary poses as recovery. The independent pixel
  // check below still stops on any unrepresented correction or manual edit.
  const { detected } = detectPulses(cache, world.camera, n)
  const ordinary =
    detected.length && decisionScope(detected.length, count) === 'segment'
      ? fitOrdinaryPoses(cache, world.camera, n, detected)
      : null
  const cleanPass = ordinary && cacheRaster(ordinary.normal, ordinary.fit, world.camera, n, 4, fit.faces)
  const collect = evidence(cache, world.camera, n)
  const images = [],
    frames = [],
    rgba = []
  let sampled = 0,
    opaque = 0,
    probeMs = 0
  for (const [t, f] of action.frames.entries()) {
    const image = pack.pixels(f)
    const pixels = Uint32Array.from({ length: n * n }, (_, q) => image.readUInt32LE(4 * q))
    rgba.push(image.toString('base64'))
    images.push(pixels)
    const clean = ordinary?.good.indexOf(t) ?? -1
    const raster = clean >= 0 ? cleanPass : pass
    raster.project(clean >= 0 ? clean : t)
    raster.raster(true, (views) => {
      const { automatic: s } = views
      for (let q = 0; q < n * n; q++) {
        const expected = s.cover[q] >= 0.5 ? s.color[q] : 0
        if (pixels[q] !== expected) throw Error([id, clip, t + 1, q, expected, pixels[q]].join(' '))
        if (expected) opaque++
      }
      const start = performance.now()
      const frame = collect(t, views)
      probeMs += performance.now() - start
      frames.push(frame)
      sampled += frame.cells.size
    })
  }

  const { edits, report, solveMs, pending } = analyze({
    id,
    clip,
    opaque,
    sampled,
    poseAt(t) {
      const i = ordinary?.good.indexOf(t) ?? -1
      return i < 0 ? { cache, fit, t } : { cache: ordinary.normal, fit: ordinary.fit, t: i }
    },
    collect,
    frames,
    images,
    cache,
    world,
    fit: ordinary?.good[0] === 0 ? ordinary.fit : fit,
    n,
    timeline,
  })
  if (ordinary) report.refitFrames = ordinary.good.map((t) => t + 1)
  console.log(id, clip, Math.round(probeMs), Math.round(solveMs))
  return {
    report,
    pending,
    view: {
      id,
      clip,
      label: entry.label,
      motion: entry.clips[options.clipIndex].label,
      timeline,
      rgba,
      edits,
    },
  }
}

// Make a standalone, trimmed experimental package in a new study directory. Copy
// clocks, pivot and camera from A, then decode from disk as a separate client.
function deliver(root, id, pack, clips, variant) {
  assert.equal(pack.manifest.directions.length, 1)
  const sheet = frameSheet(n, count * clips.length, { trim: true })
  const actions = clips.map(({ clip, edits }) => {
    const action = pack.action(clip)
    const frames = action.frames.map((f, t) => {
      const pixels = pack.pixels(f)
      for (const [q, color] of edits[t][variant]) pixels.writeUInt32LE(color, q * 4)
      const cell = sheet.add({
        pixels: Uint32Array.from({ length: n * n }, (_, i) => pixels.readUInt32LE(4 * i)),
      })
      return { ...f, cells: [cell] }
    })
    return { ...action, frames }
  })
  const dir = root + '/' + id + '/game'
  const manifest = { ...pack.manifest, actions }
  const png = sheet.encodeSheet()
  const header = new DataView(png.buffer, png.byteOffset, png.byteLength)
  readGame(manifest, header.getUint32(16), header.getUint32(20))
  mkdirSync(dir, { recursive: true })
  writeFileSync(dir + '/actions.json', JSON.stringify(manifest))
  writeFileSync(dir + '/atlas.png', png)
  const output = readActionSet(dir)
  for (const { clip, timeline, edits, rgba } of clips) {
    const action = output.action(clip)
    assert.deepEqual(playbackTimeline(action), timeline)
    for (const [t, f] of action.frames.entries()) {
      const actual = output.pixels(f)
      const original = Buffer.from(rgba[t], 'base64')
      const delta = new Map(edits[t][variant])
      for (let q = 0; q < n * n; q++)
        assert.equal(actual.readUInt32LE(4 * q), delta.get(q) ?? original.readUInt32LE(4 * q))
    }
  }
}

export async function runStudy({
  name,
  variant,
  pilot,
  holdout,
  validation,
  evidence,
  analyze,
  finish,
  args = process.argv.slice(2),
  panel,
}) {
  const group = args[0] ?? 'pilot'
  const sets = validation ? { pilot, holdout, validation } : { pilot, holdout }
  const custom = /^library:[a-z0-9_-]+$/i.test(group)
  const selected = args.slice(1)
  if (
    custom
      ? !selected.length || new Set(selected).size !== selected.length
      : !Object.hasOwn(sets, group) || selected.length
  )
    throw Error('使用 ' + Object.keys(sets).join('、') + ' 或 library:条目名 加不同的动作名')
  const cases = custom ? [[group.slice(8), ...selected]] : sets[group]
  mkdirSync('assets/runs', { recursive: true })
  const root = mkdtempSync('assets/runs/' + name + '-')
  console.log(root)

  const reports = [],
    views = []
  for (const [id, ...clips] of cases) {
    const file = library + id
    const pack = readActionData(JSON.parse(readFileSync(file + '.json')), readFileSync(file + '.png'))
    const results = []
    for (const clip of clips) results.push(await study(id, clip, pack, evidence, analyze))
    finish?.(results, n)
    const bundle = results.map(({ view }) => view)
    reports.push(...results.map(({ report }) => report))
    views.push(...bundle)
    deliver(root, id, pack, bundle, variant)
  }
  writeFileSync(root + '/stats.json', JSON.stringify(reports, null, 2))
  const template = readFileSync(new URL('./surface-study.html', import.meta.url), 'utf8')
  const data = JSON.stringify({ custom, clips: views, name, group }).replaceAll('<', '\\u003c')
  writeFileSync(
    root + '/review.html',
    template
      .replace('<!-- study panel -->', () => (panel ? readFileSync(panel, 'utf8') : ''))
      .replace('__STUDY__', () => data),
  )
}
