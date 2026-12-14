import { makeScene } from '../src/scene.js'
import { captureGeometry } from '../src/cache.js'
import { cacheRaster } from '../src/raster.js'
import { fitRegions } from '../src/rigid.js'
import { paint, temporal } from '../src/bake.js'
import { squeezeX, torsoReference, visorChanges, projectOrigins } from '../src/fixtures/pulse.js'

export const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length

export async function stressInput({
  frames = 24,
  n = 64,
  hits = [8],
  scope = 'head',
  amount = 0.01,
  amplitudes,
  start = 0,
} = {}) {
  const world = await makeScene({ model: 'sprout', action: 'motion' })
  const original = captureGeometry(world, frames)
  const { origins } = torsoReference(world, frames, n)
  const positions = original.positions.map((p, t) => {
    if (!hits.includes(t)) return p
    const q = p.slice()
    for (let i = 0; i < q.length; i += 3)
      q[i] = squeezeX(p[i], p[i + 1], origins[t], { scope, amount: amplitudes?.[t] ?? amount })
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
  function render(penalty) {
    const masks = temporal(samples, fit.tracks, n, penalty)
    return samples.map(({ color }, i) => ({ pixels: paint(color, masks[i], n, false) }))
  }
  const b1 = render(0)
  const hybrid = render(0.24)
  return { fit, samples, b1, hybrid }
}

export function renderB2(samples, n) {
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
  return renderB2(
    origins.map((_, t) => {
      raster.project(t)
      return raster.raster(true)
    }),
    n,
  )
}

// The only measured pixels are in known torso-motion windows. These
// coordinates and offsets are never sent to the projection estimator.
export function compareWindow(a, b, input, alpha = false) {
  let count = 0
  const { offsets, n } = input
  const scale = (v) => Math.round((v * n) / 64)
  const get = ([image, t], x, y) =>
    image[t].pixels[(y + offsets[t].y) * n + x + offsets[t].x] >>> (alpha ? 24 : 0)
  for (let y = alpha ? 0 : scale(20); y < (alpha ? scale(28) : scale(31)); y++)
    for (let x = alpha ? 1 : scale(13); x < (alpha ? n - 1 : scale(36)); x++)
      count += Number(get(a, x, y) !== get(b, x, y))
  return count
}
