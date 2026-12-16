import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { library } from '../../scripts/library/paths.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { playbackTimeline } from '../../src/timing.js'
import { frameSheet } from '../../src/delivery/images.js'
import { readGame } from '../../src/delivery/reader.js'
import { readActionSet, readActionData } from './read-action-set.js'
import { organize, shadowEvidence, lightRays, halfShade } from './surface-shadows.js'

const groups = [
  ['womgl-adventurer-4', 'mengl-king', 'Walk', 'Punch_Right'],
  ['adventurers-mage', 'adventurers-knight', 'Walking_A', 'Running_A'],
  ['animals-fox', 'animals-horse', 'Walk', 'Gallop'],
  ['shipsgl-striker', 'shipsgl-zenith', 'Hover', 'Roll'],
]
const n = 64,
  count = 24
const group = process.argv[2] ?? 'pilot'
const custom = /^library:[a-z0-9_-]+$/i.test(group)
const selected = process.argv.slice(3)
if (
  custom
    ? !selected.length || new Set(selected).size !== selected.length
    : !['pilot', 'holdout'].includes(group) || selected.length
)
  throw Error('使用 pilot、holdout 或 library:条目名 加不同的动作名')
const cases = custom
  ? [[group.slice(8), ...selected]]
  : groups.map(([a, b, ...clips]) => [group === 'pilot' ? a : b, ...clips])
mkdirSync('assets/runs', { recursive: true })
const root = mkdtempSync('assets/runs/surface-shadow-')
console.log(root)

const value = (c) => 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255)

function measure(images, frames, edits, links, variant) {
  const result = {
    changed: 0,
    isolated: 0,
    split: 0,
    merged: 0,
    strongMerges: 0,
    strong: 0,
    weak: 0,
    reversed: 0,
    triples: 0,
    flips: [],
  }
  const active = new Set(),
    palette = new Set(),
    counts = []
  for (const [t, f] of frames.entries()) {
    const original = images[t],
      target = original.slice()
    const delta = new Map(variant === 'base' ? [] : edits[t][variant])
    for (const [q, color] of delta) {
      const c = f.cells.get(q)
      assert.ok(
        c.shadows > 0 &&
          color === (variant === 'half' ? halfShade(original[q], c.dark) : c.dark) &&
          color !== original[q] &&
          color >>> 24 === 255,
      )
      target[q] = color
      active.add(c)
      result.changed++
      if (
        !(q % n && delta.has(q - 1)) &&
        !(q % n < n - 1 && delta.has(q + 1)) &&
        !delta.has(q + n) &&
        !delta.has(q - n)
      )
        result.isolated++
    }
    const colors = new Set(target)
    colors.delete(0)
    counts.push(colors.size)
    for (const color of colors) palette.add(color)
    function compare(i, j) {
      if (!original[i] || !original[j]) return
      const from = value(original[i]) - value(original[j])
      const to = value(target[i]) - value(target[j])
      if (Math.abs(from) >= 18) {
        result.strong++
        if (to / from < 0.5) result.weak++
        if (to / from < 0) result.reversed++
      }
      if (original[i] === original[j] && target[i] !== target[j]) result.split++
      if (original[i] !== original[j] && target[i] === target[j]) {
        result.merged++
        if (Math.abs(from) >= 18) result.strongMerges++
      }
    }
    for (let i = 0; i < target.length; i++) {
      assert.equal(original[i] >>> 24, target[i] >>> 24)
      if (i % n !== n - 1) compare(i, i + 1)
      if (i + n < target.length) compare(i, i + n)
    }
  }
  for (const [t, f] of frames.entries()) {
    for (const a of f.cells.values()) {
      const b = links.get(a),
        c = links.get(b)
      if (!c) continue
      result.triples++
      if (active.has(a) === active.has(c) && active.has(a) !== active.has(b)) {
        result.flips.push({
          at: ((t + 1) % count) + 1,
          path: [a, b, c].map((p) => [p.q % n, Math.floor(p.q / n), p.shadows, p.hits]),
          dark: active.has(b),
          face: b.face,
        })
      }
    }
  }
  return { ...result, colors: palette.size, peak: Math.max(...counts) }
}

// Independent follow-up. Check the middle frame's physical surface point
// at all three poses instead of casting from a different tap each time.
function auditFlips(flips, frames, cache, camera) {
  const { primitive } = primitiveMap(cache)
  const requests = frames.map(() => [])
  for (const flip of flips) {
    const t = flip.at - 1
    const [x, y] = flip.path[1]
    const anchor = frames[t].cells.get(y * n + x)
    flip.fixed = []
    for (const i of [0, 1, 2]) requests[(t + i - 1 + count) % count].push({ flip, i, anchor })
  }
  for (const [t, list] of requests.entries()) {
    if (!list.length) continue
    const cast = lightRays(
      cache.positions[t],
      cache.topology,
      primitive,
      (n * camera.zoom) / (camera.right - camera.left),
    )
    for (const { flip, i, anchor } of list) flip.fixed[i] = Number(cast(anchor.face, anchor.weights))
  }
}

async function study(id, clip, pack) {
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
  const collect = shadowEvidence(cache, world.camera, n)
  const images = [],
    frames = [],
    rgba = []
  let lit = 0,
    opaque = 0,
    probeMs = 0
  for (const [t, f] of action.frames.entries()) {
    const image = pack.pixels(f)
    const pixels = Uint32Array.from({ length: n * n }, (_, q) => image.readUInt32LE(4 * q))
    rgba.push(image.toString('base64'))
    images.push(pixels)
    pass.project(t)
    pass.raster(true, (views) => {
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
      lit += frame.cells.size
    })
  }
  const start = performance.now()
  const { edits, links } = organize(frames, n, timeline.loop)
  const solveMs = performance.now() - start
  const report = { id, clip, opaque, lit, links: links.size }
  for (const [t, row] of edits.entries()) {
    // Very dark pigments may round back to the original. Count only visible changes.
    row.half = row.joint
      .map(([q, dark]) => [q, halfShade(images[t][q], dark)])
      .filter(([q, color]) => color !== images[t][q])
  }
  for (const v of ['base', 'local', 'joint', 'half']) report[v] = measure(images, frames, edits, links, v)
  if (report.half.changed === report.joint.changed) assert.deepEqual(report.half.flips, report.joint.flips)
  auditFlips(report.joint.flips, frames, cache, world.camera)
  if (report.half.changed === report.joint.changed) report.half.flips = report.joint.flips
  else auditFlips(report.half.flips, frames, cache, world.camera)
  console.log(id, clip, Math.round(probeMs), Math.round(solveMs))
  return {
    report,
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

// Make a standalone, trimmed D package in a new study directory. Copy
// clocks, pivot and camera from A, then decode from disk as a separate client.
function deliver(id, pack, clips) {
  assert.equal(pack.manifest.directions.length, 1)
  const sheet = frameSheet(n, count * clips.length, { trim: true })
  const actions = clips.map(({ clip, edits }) => {
    const action = pack.action(clip)
    const frames = action.frames.map((f, t) => {
      const pixels = pack.pixels(f)
      for (const [q, color] of edits[t].half) pixels.writeUInt32LE(color, q * 4)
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
      const delta = new Map(edits[t].half)
      for (let q = 0; q < n * n; q++)
        assert.equal(actual.readUInt32LE(4 * q), delta.get(q) ?? original.readUInt32LE(4 * q))
    }
  }
}

const reports = [],
  views = []
for (const [id, ...clips] of cases) {
  const file = library + id
  const pack = readActionData(JSON.parse(readFileSync(file + '.json')), readFileSync(file + '.png'))
  for (const clip of clips) {
    const { report, view } = await study(id, clip, pack)
    reports.push(report)
    views.push(view)
  }
  deliver(id, pack, views.slice(-clips.length))
}
writeFileSync(root + '/stats.json', JSON.stringify(reports, null, 2))
const template = readFileSync(new URL('./surface-shadow.html', import.meta.url), 'utf8')
const data = JSON.stringify({ custom, clips: views }).replaceAll('<', '\\u003c')
writeFileSync(
  root + '/review.html',
  template.replace('__STUDY__', () => data),
)
