// A read-only test for the three solid GLBs. The production selector never
// sees this table or the optimistic bound on the number of available cells.
import assert from 'node:assert/strict'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { detectPulses } from '../../src/pipeline/motion/recovery.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { observeDetails } from '../../src/pipeline/render/details.js'
import { applyLayout } from '../../src/pipeline/render/layout.js'

const eyes = {
  'womgl-formal': [
    ['0/1/1', '0/0/0', '0/0/3'],
    ['0/1/3', '0/0/0'],
  ],
  'womgl-casual': [
    ['2/2/0', '2/0/0', '2/0/1'],
    ['2/2/1', '2/0/0'],
  ],
  'mengl-king': [
    ['2/3/0', '2/0/0', '2/0/1'],
    ['2/3/1', '2/0/0'],
  ],
}
const n = 64
function separated([left, right]) {
  return left.some((a) =>
    right.some((b) => Math.abs((a % n) - (b % n)) > 1 || Math.abs(Math.floor(a / n) - Math.floor(b / n)) > 1),
  )
}

// Allow even a single visible tap, with no size, contrast or score tests.
// Preserve the original exact contributors and the one-cell separation rule.
function available(pins, primitive, sample, base, dense) {
  const counts = [0, 0],
    slots = [[], []],
    existing = [[], []]
  for (let q = 0; q < n * n; q++) {
    const x = q % n,
      y = Math.floor(q / n)
    const contributors = new Set()
    if (sample.cover[q] >= 0.5) {
      for (let i = 0; i < 16; i++) {
        const k = (4 * y + Math.floor(i / 4)) * 4 * n + 4 * x + (i % 4)
        if (primitive[base.faces[k]] === primitive[sample.face[q]] && base.rgba[k] === sample.color[q])
          contributors.add(base.tags[k])
      }
    }
    const hits = [0, 0]
    for (let i = 0; i < 64; i++) {
      const k = (8 * y + Math.floor(i / 8)) * 8 * n + 8 * x + (i % 8)
      if (!dense.faces[k]) continue
      for (let j = 0; j < 2; j++) if (dense.tags[k] === pins[j].detail) hits[j]++
    }
    for (let j = 0; j < 2; j++) {
      counts[j] += hits[j]
      if (contributors.has(pins[j].detail)) existing[j].push(q)
      if (hits[j] && contributors.size && [...contributors].every((key) => pins[j].over.includes(key)))
        slots[j].push(q)
    }
  }
  return {
    counts,
    existing,
    possible: separated(existing.map((cells, i) => (cells.length ? cells : slots[i]))),
  }
}

export async function eyePositions(actor, clip, front = false) {
  const { options } = await resolveInput({ source: 'library:' + actor, clip }, process.cwd())
  if (front) options.framing = { ...options.framing, yaw: 0 }
  const world = await makeScene({ ...options, frames: 24, size: n, details: 'scan' })
  const cache = captureGeometry(world, 24),
    fit = fitRegions(cache, world.camera, n)
  assert.deepEqual(detectPulses(cache, world.camera, n).detected, [])
  const { primitive } = primitiveMap(cache)
  const pins = eyes[actor].map(([detail, ...over]) => ({ detail, over }))
  const collect = observeDetails(
    n,
    4,
    primitive,
    pins.map((p) => p.detail),
    fit.faces,
  )
  return function probe(dx = 0, dy = 0) {
    const camera = world.camera.clone()
    camera.setViewOffset(n, n, dx, dy, n, n)
    const base = cacheRaster(cache, fit, camera, n, 4),
      fine = cacheRaster(cache, fit, camera, n, 8)
    return (t) => {
      base.project(t)
      fine.project(t)
      let result
      base.raster(true, ({ sample, grid, refined }) =>
        fine.raster(true, ({ grid: dense }) => {
          assert.ok(!refined, 'fixture assumes solid colors')
          const { counts, existing, possible } = available(pins, primitive, sample, grid, dense)
          const layout = collect(sample, grid, null, {}, dense)
          const vote = (weight, chosen = pins) =>
            applyLayout(
              sample.color,
              layout,
              chosen.map((pin) => ({ ...pin, weight })),
            ).details
          const both = ({ edits }) => {
            return separated(
              pins.map((p, i) => [
                ...existing[i],
                ...edits.filter((e) => e.detail === p.detail).map((e) => n * e.y + e.x),
              ]),
            )
          }
          // Materialize everything before the scratch grids are reused.
          const low = vote(16),
            high = vote(64)
          result = {
            counts,
            possible,
            low,
            high,
            both16: both(low),
            both64: both(high),
            singles: pins.map((p) => ['kept', 'changed'].includes(vote(21, [p]).status[0])),
          }
        }),
      )
      return result
    }
  }
}
