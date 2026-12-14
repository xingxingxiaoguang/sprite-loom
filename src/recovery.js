import { fitRegions } from './rigid.js'
import { cacheRaster } from './raster.js'

function upperMedian(values, scratch) {
  scratch.set(values)
  return scratch.sort()[values.length >> 1]
}

// Count all three directed edges of each triangle, including shared edges.
// Only T lengths are retained at once. World-space lengths are invariant
// to rigid translation and rotation.
export function detectPulses({ positions, topology }, camera, n) {
  const T = positions.length
  const lengths = new Float64Array(T),
    scratch = new Float64Array(T),
    scores = new Float64Array(T)
  const pixel = (camera.right - camera.left) / (n * camera.zoom)
  for (let k = 0; k < topology.length; k++) {
    const i = 3 * topology[k],
      j = 3 * topology[k % 3 === 2 ? k - 2 : k + 1]
    for (let t = 0; t < T; t++) {
      const p = positions[t]
      const x = p[i] - p[j],
        y = p[i + 1] - p[j + 1],
        z = p[i + 2] - p[j + 2]
      lengths[t] = Math.sqrt(x * x + y * y + z * z) / pixel
    }
    const ref = upperMedian(lengths, scratch)
    for (let t = 0; t < T; t++) scores[t] += (lengths[t] - ref) ** 2
  }
  for (let t = 0; t < T; t++) scores[t] = Math.sqrt(scores[t] / topology.length)
  const threshold = Math.max(0.001, 6 * upperMedian(scores, scratch))
  const detected = []
  for (let t = 0; t < T; t++) if (scores[t] > threshold) detected.push(t)
  return { scores, threshold, detected }
}

export function recover(cache, camera, n, reference, projected, { prototype = false } = {}) {
  const stats = detectPulses(cache, camera, n)
  const { detected } = stats
  function fallback(reason) {
    return { samples: projected, fit: reference, info: { ...stats, reason } }
  }
  if (!detected.length) return fallback('clean')
  if (prototype && (detected.length > 4 || detected.includes(0))) return fallback('prototype-limit')
  if (!prototype && detected.length * 4 > cache.positions.length) return fallback('sustained')
  return refitNormal(cache, camera, n, reference, projected, stats)
}

// Preserve the original time axis and phase regardless of the admission policy.
export function refitNormal(cache, camera, n, reference, projected, stats) {
  const { detected } = stats
  const good = Array.from(cache.positions.keys()).filter((i) => !detected.includes(i))
  const normal = {
    ...cache,
    positions: good.map((i) => cache.positions[i]),
    normals: good.map((i) => cache.normals[i]),
  }
  const fit = fitRegions(normal, camera, n, cache.positions[0])
  const raster = cacheRaster(normal, fit, camera, n, 4, reference.faces)
  const samples = projected.slice()
  good.forEach((original, i) => {
    raster.project(i)
    samples[original] = raster.raster(true)
  })
  return { samples, fit, firstClean: good[0], info: { ...stats, reason: 'isolated' } }
}
