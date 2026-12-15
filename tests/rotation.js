// Read-only experiment: can rotating a finished sprite stand in for a new view?
// This uses the published Scale2x rules and our own inverse sampler. It does
// not reproduce Aseprite's selection, compositing or fixed-point rounding.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode, encode } from 'fast-png'
import motion from '../jobs/area-motion.json' with { type: 'json' }
import { library } from '../scripts/library/paths.js'
import { resolveInput } from '../scripts/cli/sources.js'
import { makeScene } from '../src/bake.js'
import { captureGeometry } from '../src/inputs/cache.js'
import { fitRegions } from '../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../src/pipeline/render/raster.js'
import { colorDistance } from '../src/pipeline/render/resolve.js'

const n = 64,
  frames = 24
const angles = Array.from({ length: frames }, (_, t) => (2 * Math.PI * t) / frames)
const directory = process.argv[2]
if (directory) mkdirSync(directory)

// https://www.scale2x.it/algorithm — copy a shared neighbor at a corner.
function expand(src) {
  const w = Math.sqrt(src.length)
  const out = new Uint32Array(4 * src.length)
  for (let i = 0; i < out.length; i++) {
    const x = i % (2 * w),
      y = Math.floor(i / (2 * w))
    const k = (y >> 1) * w + (x >> 1)
    const left = x < 2 ? src[k] : src[k - 1],
      right = x >= 2 * w - 2 ? src[k] : src[k + 1]
    const up = src[k - w] ?? src[k],
      down = src[k + w] ?? src[k]
    const a = x % 2 ? right : left,
      b = y % 2 ? down : up
    out[i] = left !== right && up !== down && a === b ? a : src[k]
  }
  return out
}

function rotations(first) {
  const dense = expand(expand(expand(first)))
  return ({ angle, x, y }) => {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const nearest = new Uint32Array(n * n),
      scale2x = new Uint32Array(n * n)
    for (let i = 0; i < nearest.length; i++) {
      const u = (i % n) + 0.5 - x,
        v = Math.floor(i / n) + 0.5 - y
      const a = c * u + s * v,
        b = c * v - s * u
      if (a < 0 || b < 0 || a >= n || b >= n) continue
      nearest[i] = first[Math.floor(b) * n + Math.floor(a)]
      scale2x[i] = dense[Math.floor(b * 8) * n * 8 + Math.floor(a * 8)]
    }
    return { nearest, scale2x }
  }
}

// An isolated diagonal and a separate field of widely spaced, distinct dots.
// Neither test depends on a 3D reference or on any one artwork's palette.
function details() {
  const line = new Uint32Array(n * n),
    dots = new Uint32Array(n * n)
  for (let i = 24; i < 40; i++) line[i * n + i] = 0xffffffff
  for (let y = 18; y <= 46; y += 4) for (let x = 18; x <= 46; x += 4) dots[y * n + x] = 0xff000000 + y * n + x
  // Isolate the area lost in the magnification step, before any rotation.
  const dotCount = dots.filter(Boolean).length
  let enlarged = dots
  const dotArea = [2, 4, 8].map((scale) => {
    enlarged = expand(enlarged)
    return { scale, area: enlarged.filter(Boolean).length / dotCount }
  })
  const spinLine = rotations(line),
    spinDots = rotations(dots)
  function connected(pixels) {
    const remaining = new Set(Array.from(pixels.keys()).filter((i) => pixels[i]))
    if (!remaining.size) return false
    const pending = [remaining.values().next().value]
    while (pending.length) {
      const i = pending.pop()
      if (!remaining.delete(i)) continue
      for (const d of [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1]) pending.push(i + d)
    }
    return !remaining.size
  }
  const results = { nearest: { broken: 0, lost: 0 }, scale2x: { broken: 0, lost: 0 } }
  for (const angle of angles) {
    const a = Math.cos(angle),
      b = Math.sin(angle)
    const tr = { angle, x: ((1 - a + b) * n) / 2, y: ((1 - a - b) * n) / 2 }
    const lines = spinLine(tr),
      points = spinDots(tr)
    for (const [key, result] of Object.entries(results)) {
      if (!connected(lines[key])) result.broken++
      result.lost += dotCount - new Set(points[key].filter(Boolean)).size
    }
  }
  return { dotArea, dotFrames: dotCount * frames, ...results }
}

// Least squares, allowing both methods the same free rotation and translation.
// Use corresponding projected vertices including occluded ones, not image data.
function fit2d(a, b) {
  const mean = (p) => p.reduce((s, v) => s + v, 0) / p.length
  const ax = mean(a.x),
    ay = mean(a.y),
    bx = mean(b.x),
    by = mean(b.y)
  let dot = 0,
    cross = 0
  for (let k = 0; k < a.x.length; k++) {
    const u = a.x[k] - ax,
      v = a.y[k] - ay,
      r = b.x[k] - bx,
      t = b.y[k] - by
    dot += u * r + v * t
    cross += u * t - v * r
  }
  const angle = Math.atan2(cross, dot),
    c = Math.cos(angle),
    s = Math.sin(angle)
  const x = bx - c * ax + s * ay,
    y = by - s * ax - c * ay
  let error = 0
  for (let k = 0; k < a.x.length; k++) {
    error += (c * a.x[k] - s * a.y[k] + x - b.x[k]) ** 2 + (s * a.x[k] + c * a.y[k] + y - b.y[k]) ** 2
  }
  return { angle, x, y, rms: Math.sqrt(error / a.x.length) }
}

function project(pass, t, count) {
  pass.project(t)
  const axis = () => new Float64Array(count)
  const x = axis(),
    y = axis()
  const { color, cover } = pass.raster(true, ({ data, delta }) => {
    for (let i = 0; i < count; i++) {
      x[i] = data[4 * i] + delta[2 * i]
      y[i] = data[4 * i + 1] + delta[2 * i + 1]
    }
  })
  return { x, y, pixels: color.map((p, i) => (cover[i] >= 0.5 ? p : 0)) }
}

function compare(target, estimate) {
  let xor = 0,
    foreground = 0,
    strong = 0,
    shared = 0
  for (const [i, p] of target.entries()) {
    const q = estimate[i]
    if (p) foreground++
    if (!!p !== !!q) xor++
    if (p && q) {
      shared++
      if (colorDistance(p, q) >= 48) strong++
    }
  }
  return { xor, foreground, strong, shared }
}

async function measure(input) {
  const { entry, options } = await resolveInput(input, process.cwd())
  const { width, data } = decode(readFileSync(library + entry.id + '.png'))
  const atlas = new Uint32Array(data.buffer, data.byteOffset, data.length / 4)
  const world = await makeScene(options),
    cache = captureGeometry(world, frames)
  const fit = fitRegions(cache, world.camera, n)
  const pass = cacheRaster(cache, fit, world.camera, n, 4)
  const first = project(pass, 0, cache.count)
  const sample = rotations(first.pixels)
  const rows = []
  // Optional inspection sheets, one row per method, with the 3D reference last.
  const sheets = directory && {
    plane: new Uint32Array(3 * frames * n * n),
    roll: new Uint32Array(3 * frames * n * n),
  }
  for (const [t, angle] of angles.entries()) {
    // Spin the camera about the optical axis with the pose and light frozen.
    const camera = world.camera.clone().rotateZ(angle)
    camera.updateMatrixWorld()
    const plane = project(cacheRaster(cache, fit, camera, n, 4), 0, cache.count)
    const roll = project(pass, t, cache.count)
    for (let y = 0; y < n; y++) {
      const k = (options.clipIndex * n + y) * width + t * n
      assert.deepEqual(roll.pixels.subarray(y * n, (y + 1) * n), atlas.subarray(k, k + n), input.id)
    }
    for (const [mode, target] of Object.entries({ plane, roll })) {
      const transform = fit2d(first, target)
      if (mode === 'plane') assert.ok(transform.rms < 1e-6)
      const { nearest, scale2x } = sample(transform)
      if (t === 0 || (mode === 'plane' && t % 6 === 0)) assert.deepEqual(nearest, scale2x)
      if (t === 0) assert.deepEqual(nearest, target.pixels)
      if (sheets)
        for (const [i, p] of [nearest, scale2x, target.pixels].entries()) {
          for (let y = 0; y < n; y++)
            sheets[mode].set(p.subarray(y * n, (y + 1) * n), ((i * n + y) * frames + t) * n)
        }
      const row = {
        id: input.id,
        mode,
        frame: t + 1,
        rms: transform.rms,
        nearest: compare(target.pixels, nearest),
        scale2x: compare(target.pixels, scale2x),
      }
      rows.push(row)
    }
  }
  if (sheets)
    for (const [mode, pixels] of Object.entries(sheets)) {
      const data = new Uint8Array(pixels.buffer)
      writeFileSync(
        join(directory, input.id + '-' + mode + '.png'),
        encode({ width: n * frames, height: 3 * n, channels: 4, data }),
      )
    }
  return rows
}

const round = (v) => Number(v.toFixed(3))
function summary(rows) {
  function stats(key) {
    const sum = (field) => rows.reduce((s, r) => s + r[key][field], 0)
    return {
      maskPercent: round((100 * sum('xor')) / sum('foreground')),
      strongPercent: round((100 * sum('strong')) / sum('shared')),
    }
  }
  return {
    count: rows.length,
    meanRms: round(rows.reduce((s, r) => s + r.rms, 0) / rows.length),
    nearest: stats('nearest'),
    scale2x: stats('scale2x'),
  }
}

const rows = []
console.log('single-pixel controls', JSON.stringify(details()))
for (const input of motion.clips.filter((c) => c.clip === 'Roll')) rows.push(...(await measure(input)))
if (directory) writeFileSync(join(directory, 'frames.json'), JSON.stringify(rows))
for (const mode of ['plane', 'roll']) {
  const group = rows.filter((r) => r.mode === mode)
  console.log(mode, JSON.stringify(summary(group)))
  for (const id of new Set(group.map((r) => r.id)))
    console.log(id, JSON.stringify(summary(group.filter((r) => r.id === id))))
}
