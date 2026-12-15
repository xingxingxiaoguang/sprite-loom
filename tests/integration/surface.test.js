import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bake, makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { resolveInput } from '../../scripts/cli/sources.js'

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

// All six clips share a rigid translation, but still pitch and roll. Count
// possible flashes after translation only. Rotation and highlights also count.
function inspectHover({ n, T, stable, offsets }) {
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

test('ship hover keeps the gold panel, silhouettes and real motion', async (t) => {
  const { default: job } = await import('../../jobs/hover.json', { with: { type: 'json' } })
  let others = 0
  const pulses = { striker: 19, zenith: 3, bob: 19, challenger: 21, pancake: 11, dispatcher: 31 }
  assert.deepEqual(job.clips.map((c) => c.id).sort(), Object.keys(pulses).sort())
  for (const input of job.clips) {
    const { options } = await resolveInput({ ...job.defaults, ...input }, process.cwd())
    const result = await bake({ ...options, size: 64, frames: 24 })
    assert.equal(result.groups, 1)
    const info = inspectHover(result)
    t.diagnostic(input.id + ' · ' + info.flashes + ' 次强闪回候选，' + info.pulses + ' 次单帧显隐')
    assert.equal(info.pulses, pulses[input.id])
    if (input.id === 'striker') {
      for (const frame of [14, 15, 16]) {
        const color = info.at(frame, 22, 34)
        const r = color & 255,
          g = (color >> 8) & 255,
          b = (color >> 16) & 255
        // Warm grey also has R > G > B. The gold panel keeps a strong red-blue contrast.
        assert.ok(r > g && g > b && r - b >= 48, `lost gold in frame ${frame + 1}: RGB ${r},${g},${b}`)
      }
      assert.ok(info.flashes < 189)
    } else others += info.flashes
  }
  assert.ok(others < 1545)
})
