import { baseline, renderB2, score, stressInput } from './stress-case.js'
import { skinFixture } from '../tests/skin-fixture.js'
import { makeScene } from '../src/scene.js'
import { captureGeometry } from '../src/cache.js'
import { fitRegions } from '../src/rigid.js'
import { cacheRaster } from '../src/raster.js'
import { recover, refitNormal } from '../src/recovery.js'
import { proposeContinuity } from '../src/continuity.js'

export const pairs = [
  { name: 'continuous', union: [1, 2, 3, 4, 5, 6, 7] },
  { name: 'split', union: [1, 2, 3, 12, 13, 14, 15] },
]

export async function pairedInput(pair, count) {
  const input = await stressInput({ hits: pair.union.slice(0, count) })
  return prepare({ ...input, union: pair.union })
}

export function prepare(input) {
  const { fit, samples } = baseline(input)
  const recovery = recover(input.cache, input.camera, input.n, fit, samples)
  return { ...input, fit, samples, recovery }
}

// Use the same automatic decisions as compare(), even for the isolated
// six-frame controls. No injected hit list reaches the renderer.
export function variants({ cache, camera, n, fit }, recovery) {
  const proposed = proposeContinuity(cache, camera, n, fit, recovery)
  const take = new Set(proposed.events.filter((e) => e.status === 'auto').flatMap((e) => e.frames))
  return {
    events: proposed.events,
    base: renderB2(recovery.samples, n),
    candidate: renderB2(proposed.samples, n),
    auto: renderB2(
      recovery.samples.map((sample, t) => (take.has(t + 1) ? proposed.samples[t] : sample)),
      n,
    ),
  }
}

export function measure(images, input) {
  // Exclude the *union* of the pair from both denominators.
  const { all, normal, pairs, seam, switches } = score(images, { ...input, hits: input.union })
  const edges = switches.flatMap((value, t) => {
    const previous = (t + images.length - 1) % images.length
    return input.hits.includes(t) !== input.hits.includes(previous) ? [value] : []
  })
  return { all: all.toFixed(2), normal: normal.toFixed(2), pairs, seam, edges }
}

// Experimental control: change only the admission rule, leave all existing
// geometry, threshold and voting code alone.
export function relaxed(input) {
  const { cache, camera, n, fit, samples, recovery } = input
  return recovery.info.reason === 'sustained'
    ? refitNormal(cache, camera, n, fit, samples, recovery.info)
    : recovery
}

export function referenceImages({ cache, camera, n }, clean) {
  const fit = fitRegions(clean, camera, n)
  const raster = cacheRaster(cache, fit, camera, n, 4)
  return renderB2(
    cache.positions.map((_, t) => {
      raster.project(t)
      return raster.raster(true)
    }),
    n,
  )
}

export function mismatch(images, reference, indices = images.keys()) {
  let differences = 0
  for (const t of indices) {
    const actual = images[t].pixels
    const expected = reference[t].pixels
    for (let i = 0; i < actual.length; i++) differences += Number(actual[i] !== expected[i])
  }
  return differences
}

// Exercise one deforming cap while the rest of the morph mesh keeps jumping.
// Deform vertices in the local moving frame, using the actual morph target
// to identify the test region. Nothing about this mask is passed to the solver.
export async function squashInput() {
  const world = await makeScene({ model: 'morph', action: 'motion' })
  const clean = captureGeometry(world, 24)
  const geo = world.root.children[0].geometry
  const offsets = geo.morphAttributes.position[0].array
  const rest = geo.attributes.position.array
  const hits = [3, 4, 5, 6, 7, 8, 9]
  const positions = clean.positions.map((p, t) => {
    if (!hits.includes(t)) return p
    const amount = [0.06, 0.12, 0.18, 0.22, 0.18, 0.12, 0.06][t - hits[0]]
    const q = p.slice()
    for (let i = 0; i < p.length; i += 3) {
      if (offsets[i + 1] === 0) continue
      const height = Math.max(0, rest[i + 1] + 4)
      q[i + 1] -= height * amount
      q[i] += rest[i] * Math.min(1, height / 8) * amount * 0.6
    }
    return q
  })
  return prepare({ cache: { ...clean, positions }, camera: world.camera, n: 64, hits, clean })
}

export async function heldOut() {
  const options = { model: 'glb', action: 'motion', frames: 36, size: 64, outline: false }
  const file = await skinFixture({ bursts: true })
  const world = await makeScene({ ...options, file })
  const plain = await makeScene({ ...options, file: await skinFixture() })
  const clean = captureGeometry(plain, 36)
  const hits = [4, 5, 6, 7, 8, 22, 23, 24, 25, 26]
  return prepare({ cache: captureGeometry(world, 36), camera: world.camera, n: 64, hits, clean, file })
}
