// Compare the actual delivered atlases. The solver supplies only the integer
// translation for a fully rigid clip, never a new registration of two images.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { makeScene } from '../src/bake.js'
import { resolveInput } from '../scripts/cli/sources.js'
import { captureGeometry } from '../src/inputs/cache.js'
import { fitRegions } from '../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../src/pipeline/render/raster.js'
import {
  centerFirst,
  colorDistance,
  colorVote,
  primitiveMap,
  resolvePixels,
} from '../src/pipeline/render/resolve.js'

const [before, after, mode] = process.argv.slice(2)
if (!after || (mode && mode !== '--probe'))
  throw Error('node tests/footprint.js <original> <candidate> [--probe]')
const report = (dir) => JSON.parse(readFileSync(join(dir, 'report.json')))
const original = report(before)
const candidate = report(after)
assert.ok(original.ok && candidate.ok)
const spec = ({ id, source, settings, layout }) => ({ id, source, settings, layout })
assert.deepEqual(candidate.clips.map(spec), original.clips.map(spec))
function atlas(dir, { id, settings: { size: n, frames }, layout: { columns } }) {
  const { data, width, height, channels } = decode(readFileSync(join(dir, id, 'sheet.png')))
  assert.deepEqual([width, height, channels], [columns * n, Math.ceil(frames / columns) * n, 4])
  const rgba = new Uint32Array(data.buffer, data.byteOffset, width * height)
  return Array.from({ length: frames }, (_, t) => {
    const pixels = new Uint32Array(n * n)
    for (let y = 0; y < n; y++) {
      const start = (Math.floor(t / columns) * n + y) * width + (t % columns) * n
      pixels.set(rgba.subarray(start, start + n), y * n)
    }
    return pixels
  })
}

function flash(a, c, b) {
  return a && c && b && colorDistance(a, b) <= 8 && Math.min(colorDistance(a, c), colorDistance(b, c)) >= 48
}

function inspect(frames, n, loop, shift) {
  const flashes = new Set()
  let edges = 0,
    foreground = 0
  for (const [t, pixels] of frames.entries()) {
    const adjacent = loop || (t > 0 && t < frames.length - 1)
    const at = (step, x, y) => {
      const i = (t + step + frames.length) % frames.length
      const u = x + shift[i].x - shift[t].x,
        v = y + shift[i].y - shift[t].y
      return u < 0 || u >= n || v < 0 || v >= n ? 0 : frames[i][v * n + u]
    }
    for (let k = 0; k < pixels.length; k++) {
      const c = pixels[k]
      if (!c) continue
      foreground++
      const x = k % n,
        y = Math.floor(k / n)
      for (const j of [x < n - 1 ? k + 1 : -1, k + n])
        if (pixels[j] && colorDistance(pixels[j], c) >= 48) edges++
      if (!adjacent) continue
      const a = at(-1, x, y),
        b = at(1, x, y)
      if (flash(a, c, b)) flashes.add([t + 1, x, y].join(','))
    }
  }
  return {
    flashes,
    edges,
    foreground,
    unique: new Set(frames.map((f) => createHash('sha256').update(f).digest('hex'))).size,
  }
}

// Same camera-space displacement as scripts/library/probe.js.
function drift(cache, camera, n) {
  const T = cache.positions.length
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

// Only revisit the observed difference set. Use the same screen positions
// and integer translations as the atlas test, not a new surface anchor.
function referenceProbe(n, shifts, primitive, keys) {
  const frames = shifts.length
  const requests = Array.from({ length: frames }, () => new Set())
  const triples = keys.map((key) => {
    const [frame, x, y] = key.split(',').map(Number)
    const t = frame - 1
    return [-1, 0, 1].map((step) => {
      const i = (t + step + frames) % frames
      const u = x + shifts[i].x - shifts[t].x,
        v = y + shifts[i].y - shifts[t].y
      assert.ok(u >= 0 && v >= 0 && u < n && v < n)
      const q = v * n + u
      requests[i].add(q)
      return i * n * n + q
    })
  })
  const grids = [32, 64].map((size) => ({ size, order: centerFirst(1, size), colors: new Map() }))
  const choose = colorVote(64 ** 2)
  function collect(t, sample, tile) {
    for (const q of requests[t]) {
      const batch = primitive[sample.face[q]]
      for (const { size, order, colors } of grids) {
        const { faces, rgba } = tile(q % n, Math.floor(q / n), size)
        const hits = order.filter((k) => primitive[faces[k]] === batch)
        if (hits.length) colors.set(t * n * n + q, choose(rgba, hits, hits.length))
      }
    }
  }
  function classify(i) {
    const votes = grids.map(({ colors }) => triples[i].map((k) => colors.get(k)))
    if (votes.some((row) => row.some((c) => !c))) return 'miss'
    const matches = votes.map((row) => flash(...row))
    return matches[0] === matches[1] ? (matches[0] ? 'both' : 'neither') : 'split'
  }
  return { collect, results: () => Object.fromEntries(keys.map((k, i) => [k, classify(i)])) }
}

// Run from each archived renderer. Reject a replay that cannot reproduce the
// exact atlas. The diagnostic excludes outlines, temporal masks and refitting.
function probe(cache, camera, settings, shifts, expected, added, removed) {
  const { size: n, frames, loop, outline, edgeStrength, innerStrength, refit } = settings
  assert.ok(!outline && !edgeStrength && !innerStrength && !refit)
  const geometry = createHash('sha256')
  const { primitive, textured } = primitiveMap(cache)
  const reference = referenceProbe(n, shifts, primitive, [...removed, ...added])
  const coarse = resolvePixels(n, 4, { primitive, textured: textured.map(() => false) })
  const pixels = (sample) => sample.color.map((c, k) => (sample.cover[k] >= 0.5 ? c : 0))
  const base = []
  let areaPixels = 0,
    strong = 0,
    alpha = 0
  for (const pose of [cache, drift(cache, camera, n)]) {
    const fit = fitRegions(pose, camera, n)
    const pass = cacheRaster(pose, fit, camera, n, 4)
    for (let t = 0; t < frames; t++) {
      pass.project(t)
      const raw = pass.raster(false)
      const aligned = pass.raster(true, ({ grid, refined, sample, tile }) => {
        if (pose !== cache) return
        reference.collect(t, sample, tile)
        base.push(pixels(coarse(grid)))
        if (refined)
          for (let q = 0; q < refined.length; q++)
            if (refined[q] === 16 && sample.cover[q] >= 0.5) areaPixels++
      })
      for (const sample of [raw, aligned])
        geometry.update(sample.cover).update(sample.face).update(sample.owner)
      const colors = pixels(aligned)
      if (pose === cache) assert.deepEqual(colors, expected[t])
      else
        for (const [k, a] of colors.entries()) {
          const b = expected[t][k]
          if (!!a !== !!b) alpha++
          if (a && b && colorDistance(a, b) >= 48) strong++
        }
    }
  }
  const { flashes } = inspect(base, n, loop, shifts)
  return {
    geometry: geometry.digest('hex'),
    areaPixels,
    reference: reference.results(),
    alpha,
    strong,
    coarse: flashes.size,
    addedOnlyAfterRefinement: added.filter((k) => !flashes.has(k)).length,
  }
}

const results = []
for (const clip of original.clips) {
  const {
    source,
    settings: { frames, size, loop, clipIndex, assetHash },
  } = clip
  const { options, entry } = await resolveInput({ source, clip: clipIndex }, process.cwd())
  assert.equal(entry.assetHash, assetHash)
  assert.deepEqual(options.framing, clip.settings.framing)
  const world = await makeScene({ ...options, frames, size })
  const cache = captureGeometry(world, frames)
  const fit = fitRegions(cache, world.camera, size)
  const rigid = fit.groups === 1 && fit.coverage === 1
  const shifts = fit.tracks.map((track) => (rigid ? track[0] : { x: 0, y: 0 }))
  const a = atlas(before, clip),
    b = atlas(after, clip)
  let changed = 0,
    strong = 0
  for (const [t, pixels] of a.entries())
    for (let k = 0; k < pixels.length; k++) {
      const u = pixels[k],
        v = b[t][k]
      assert.equal(u >>> 24, v >>> 24, 'alpha ' + clip.id + ' ' + t + ' ' + k)
      if (u !== v) changed++
      if (colorDistance(u, v) >= 48) strong++
    }
  const [p, q] = [a, b].map((set) => inspect(set, size, loop, shifts))
  const removed = [...p.flashes].filter((k) => !q.flashes.has(k))
  const added = [...q.flashes].filter((k) => !p.flashes.has(k))
  results.push({
    id: clip.id,
    rigid,
    foreground: p.foreground,
    changed,
    strong,
    unique: [p.unique, q.unique],
    edges: [p.edges, q.edges],
    flashes: [p.flashes.size, q.flashes.size],
    removed,
    added,
    probe: mode && probe(cache, world.camera, clip.settings, shifts, b, added, removed),
  })
}
console.log(JSON.stringify(results))
