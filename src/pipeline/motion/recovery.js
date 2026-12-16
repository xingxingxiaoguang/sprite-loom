import { proposeContinuity } from './continuity.js'
import { fitRegions } from './rigid.js'
import { cacheRaster } from '../render/raster.js'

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

// A sparse event only changes its own poses. With more than a quarter
// affected, the new fit on ordinary poses must be accepted as a unit.
export function decisionScope(count, total) {
  if (count * 2 >= total) return null
  return count * 4 > total ? 'clip' : 'segment'
}

// In segment mode even an unavailable correction uses the refit for
// ordinary frames. Surface diagnostics need the original-to-clean indices.
export function fitOrdinaryPoses(cache, camera, n, detected) {
  const good = Array.from(cache.positions.keys()).filter((i) => !detected.includes(i))
  const normal = {
    ...cache,
    positions: good.map((i) => cache.positions[i]),
    normals: good.map((i) => cache.normals[i]),
  }
  const fit = fitRegions(normal, camera, n, cache.positions[0])
  return { good, normal, fit }
}

export function recover(cache, camera, n, reference, projected, inner, loop) {
  const { detected } = detectPulses(cache, camera, n)
  const fallback = (reason) => ({ base: projected, info: { detected, reason } })
  if (!detected.length) return fallback('clean')
  const scope = decisionScope(detected.length, projected.length)
  if (!scope) return fallback('insufficient')

  const { good, normal, fit } = fitOrdinaryPoses(cache, camera, n, detected)
  if (!fit.groups && scope === 'clip') return fallback('unfitted')
  const raster = cacheRaster(normal, fit, camera, n, 4, reference.faces, inner)
  const samples = projected.slice()
  good.forEach((original, i) => {
    raster.project(i)
    samples[original] = { ...raster.raster(true), groupCount: fit.groups }
  })
  const proposal = proposeContinuity(cache, camera, n, reference, {
    samples,
    fit,
    inner,
    firstClean: good[0],
    loop,
    detected,
  })
  const runs = proposal.events
  const info = {
    detected,
    reason: scope,
    groups: fit.groups,
    coverage: fit.coverage,
    runs: runs.map(({ frames, status }) => ({ frames, status })),
  }
  if (scope === 'segment') {
    if (runs.every((e) => e.status === 'unavailable'))
      return { base: samples, info: { ...info, reason: 'unsupported' } }
    return { base: samples, candidate: proposal.samples, events: runs, scope, info }
  }
  const event = {
    frames: detected.map((t) => t + 1),
    runs: info.runs,
    correctedFrames: runs.filter((e) => e.status !== 'unavailable').flatMap((e) => e.frames),
    evidence: runs.flatMap((e) => e.evidence),
    status: runs.every((e) => e.status === 'auto') ? 'auto' : 'review',
    choice: 'auto',
  }
  return { base: projected, candidate: proposal.samples, events: [event], scope, info }
}
