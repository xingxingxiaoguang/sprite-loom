import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import { bake, makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { library } from '../../scripts/library/paths.js'
import hover from '../../jobs/hover.json' with { type: 'json' }
import motion from '../../jobs/area-motion.json' with { type: 'json' }

for (const [id, clip] of [
  ['womgl-adventurer-2_75', 'Punch_Right'],
  ['animals-fox', 'Walk'],
  ['adventurers-mage', 'Running_A'],
  ['shipsgl-striker', 'Hover'],
]) {
  test(id + ' ' + clip + ' identical raw pixels with a different fit or no solver', async () => {
    const { options } = await resolveInput({ source: 'library:' + id, clip }, process.cwd())
    const world = await makeScene(options)
    const cache = captureGeometry(world, 24)
    const half = captureGeometry(world, 12)
    const fit = fitRegions(cache, world.camera, 64)
    const pass = (c, f) => cacheRaster(c, f, world.camera, 64, 4)
    const full = pass(cache, fit)
    const sparse = pass(half, fitRegions(half, world.camera, 64))
    const independent = pass(cache, null)
    const merged = pass(cache, { ...fit, faces: fit.faces.map(() => 0) })
    const renumbered = pass(cache, { ...fit, faces: fit.faces.map((v) => fit.groups - v) })
    for (let t = 0; t < 24; t++) {
      independent.project(t)
      const expected = independent.raster(false)
      for (const renderer of [full, merged, renumbered, sparse]) {
        if (renderer === sparse && t % 2) continue
        renderer.project(renderer === sparse ? t / 2 : t)
        const actual = renderer.raster(false)
        for (const key of ['cover', 'face', 'color'])
          assert.deepEqual(actual[key], expected[key], key + ' @ ' + t)
      }
    }
  })
}

function contrast(a, b) {
  return Math.max(...[0, 8, 16].map((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255))))
}

// Remove integer translation only. Rotation and highlights also count.
function inspectShip({ n, T, stable, offsets }) {
  const at = (t, x, y) => {
    const i = (t + T) % T
    const u = x + offsets[i].x
    const v = y + offsets[i].y
    return u < 0 || u >= n || v < 0 || v >= n ? 0 : stable.frames[i].pixels[v * n + u]
  }
  let flashes = 0,
    pulses = 0
  for (let t = 0; t < T; t++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = at(t - 1, x, y),
          b = at(t, x, y),
          c = at(t + 1, x, y)
        if (!!a === !!c && !!a !== !!b) pulses++
        if (a && b && c && contrast(a, c) <= 8 && Math.min(contrast(a, b), contrast(c, b)) >= 48) flashes++
      }
  return { flashes, pulses, at }
}

// P0 and P2 have identical indexes. Compare the actual RGBA row as well.
function checkAtlas(entry, row, { n, T, stable, clip }) {
  const { data, width, height, channels } = decode(readFileSync(library + entry.id + '.png'))
  assert.deepEqual([width, height, channels], [T * n, entry.clips.length * n, 4])
  assert.equal(stable.frames.length, T)
  const atlas = new Uint32Array(data.buffer, data.byteOffset, width * height)
  for (const [t, { pixels }] of stable.frames.entries()) {
    for (let y = 0; y < n; y++) {
      const start = (row * n + y) * width + t * n
      for (let x = 0; x < n; x++) {
        if (atlas[start + x] !== pixels[y * n + x])
          assert.fail(`${entry.id} ${clip} atlas mismatch at frame ${t + 1} (${x}, ${y})`)
      }
    }
  }
}

function checkStrikerHover({ n, T, stable }, at) {
  // Fixed canvas cells across the seam. Check the neighbor too: a flash
  // can move sideways without changing the total count.
  for (const [x, limit] of [
    [20, 0],
    [19, 73],
  ]) {
    const [a, b, c] = [T - 1, 0, 1].map((t) => stable.frames[t].pixels[22 * n + x])
    assert.ok(a && b && c, `lost hull at (${x}, 22)`)
    const span = Math.max(contrast(a, b), contrast(a, c), contrast(b, c))
    assert.ok(span <= limit, `seam contrast ${span} at (${x}, 22)`)
  }
  for (const frame of [14, 15, 16]) {
    const color = at(frame, 22, 34)
    const r = color & 255,
      g = (color >> 8) & 255,
      b = (color >> 16) & 255
    // Warm grey also has R > G > B. The gold panel keeps a strong red-blue contrast.
    assert.ok(r > g && g > b && r - b >= 48, `lost gold in frame ${frame + 1}: RGB ${r},${g},${b}`)
  }
}

// [color flashes, silhouette pulses] detect changes in either direction.
// Review the affected positions before updating these observations (area.md).
const observations = {
  striker: { Hover: [25, 19], Roll: [95, 913] },
  zenith: { Hover: [28, 3], Roll: [75, 207] },
  bob: { Hover: [15, 19], Roll: [40, 1224] },
  challenger: { Hover: [28, 21], Roll: [63, 747] },
  pancake: { Hover: [38, 11], Roll: [206, 713] },
  dispatcher: { Hover: [27, 31], Roll: [109, 728] },
}

for (const [clip, job] of [
  ['Hover', hover],
  ['Roll', motion],
]) {
  test('ship ' + clip + ' matches the delivered atlas and per-clip observations', async (t) => {
    const ships = job.clips.map((input) => ({ ...job.defaults, ...input })).filter((c) => c.clip === clip)
    assert.deepEqual(ships.map((c) => c.id).sort(), Object.keys(observations).sort())
    for (const input of ships) {
      const { options, entry } = await resolveInput(input, process.cwd())
      const result = await bake({ ...options, size: 64, frames: 24 })
      assert.equal(result.clip, clip)
      assert.equal(entry.clips[options.clipIndex].loop, true)
      assert.equal(result.groups, 1)
      assert.equal(result.coverage, 1)
      checkAtlas(entry, options.clipIndex, result)
      const info = inspectShip(result)
      t.diagnostic(input.id + ' · ' + info.flashes + ' 次强闪回候选，' + info.pulses + ' 次单帧显隐')
      if (clip === 'Hover' && input.id === 'striker') checkStrikerHover(result, info.at)
      assert.deepEqual([info.flashes, info.pulses], observations[input.id][clip], input.id + ' ' + clip)
    }
  })
}
