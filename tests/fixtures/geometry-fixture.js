import { skinFixture } from './skin-fixture.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { paint } from '../../src/pipeline/render/output.js'
import { squeezeX, torsoReference, projectOrigins } from '../../src/samples/pulse.js'

const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length

export async function stressInput({
  frames = 24,
  n = 64,
  hits = [8],
  scope = 'head',
  amount = 0.01,
  start = 0,
} = {}) {
  const world = await makeScene({ model: 'sprout', action: 'motion' })
  const original = captureGeometry(world, frames)
  const { origins } = torsoReference(world, frames, n)
  const positions = original.positions.map((p, t) => {
    if (!hits.includes(t)) return p
    const q = p.slice()
    for (let i = 0; i < q.length; i += 3) q[i] = squeezeX(p[i], p[i + 1], origins[t], { scope, amount })
    return q
  })
  const rotate = (list) => [...list.slice(start), ...list.slice(0, start)]
  const cache = { ...original, positions: rotate(positions), normals: rotate(original.normals) }
  const offsets = projectOrigins(rotate(origins), world.camera, n)
  return {
    cache,
    camera: world.camera,
    n,
    offsets,
    origins: rotate(origins),
    hits: hits.map((t) => (t + frames - start) % frames),
  }
}

// Keep original time adjacency. The caller's known perturbation is used for
// evaluation only. It is never passed to the recovery function.
export function score(images, { offsets, n, hits }) {
  const switches = visorChanges(images, offsets, n)
  const ordinary = switches.filter(
    (_, i) => !hits.includes(i) && !hits.includes((i + images.length - 1) % images.length),
  )
  return { all: avg(switches), normal: avg(ordinary), pairs: ordinary.length, seam: switches[0], switches }
}

export function baseline({ cache, camera, n }) {
  const fit = fitRegions(cache, camera, n)
  const raster = cacheRaster(cache, fit, camera, n, 4)
  const samples = cache.positions.map((_, i) => {
    raster.project(i)
    return raster.raster(true)
  })
  return { fit, samples }
}

export function imagesFrom(samples, n) {
  return samples.map(({ color, cover }) => ({
    pixels: paint(
      color,
      Uint8Array.from(cover, (v) => v >= 0.5),
      n,
      false,
    ),
  }))
}

// Diagnostic only: in the fixed visor crop all surfaces share the known
// torso motion. Keep the actual deformed geometry and correct only that
// translation. The rest of this image is not a valid reference.
export function visorReference({ camera, cache, n, origins, offsets }) {
  const zero = origins[0].clone().project(camera)
  const tracks = origins.map((o, i) => {
    const d = o.clone().project(camera).sub(zero)
    return [{ dx: offsets[i].x - (d.x * n) / 2, dy: offsets[i].y + (d.y * n) / 2 }]
  })
  const known = {
    tracks,
    ids: new Uint16Array(cache.count),
    weights: new Float32Array(cache.count).fill(1),
    faces: new Uint16Array(cache.triangles),
  }
  const raster = cacheRaster(cache, known, camera, n, 4)
  return imagesFrom(
    origins.map((_, t) => {
      raster.project(t)
      return raster.raster(true)
    }),
    n,
  )
}

export function referenceImages({ cache, camera, n }, clean) {
  const fit = fitRegions(clean, camera, n)
  const raster = cacheRaster(cache, fit, camera, n, 4)
  return imagesFrom(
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
  return { cache: { ...clean, positions }, camera: world.camera, n: 64, hits, clean }
}

export async function heldOut() {
  const options = { model: 'glb', action: 'motion', frames: 36, size: 64, outline: false }
  const file = await skinFixture({ bursts: true })
  const world = await makeScene({ ...options, file })
  const plain = await makeScene({ ...options, file: await skinFixture() })
  const clean = captureGeometry(plain, 36)
  const hits = [4, 5, 6, 7, 8, 22, 23, 24, 25, 26]
  return { cache: captureGeometry(world, 36), camera: world.camera, n: 64, hits, clean, file }
}

// Independent reference window for synthetic inputs.
export function visorChanges(images, offsets, n, masks) {
  const get = (t, x, y) => images[t].pixels[(y + offsets[t].y) * n + x + offsets[t].x]
  return images.map((_, i) => {
    const j = (i + images.length - 1) % images.length
    let changed = 0
    for (let y = Math.round((n * 20) / 64); y < Math.round((n * 31) / 64); y++)
      for (let x = Math.round((n * 13) / 64); x < Math.round((n * 36) / 64); x++)
        if (get(i, x, y) !== get(j, x, y)) {
          changed++
          if (masks) masks[i][(y + offsets[i].y) * n + x + offsets[i].x] = 1
        }
    return changed
  })
}
