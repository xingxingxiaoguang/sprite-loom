import { makeScene } from './scene.js'
import { cacheRaster } from './raster.js'
import { captureGeometry } from './cache.js'
import { fitRegions } from './rigid.js'
import { makeReview, choicesFor, selectedSamples } from './review.js'
import { recover } from './recovery.js'
import { renderFrames } from './output.js'
import { defaults } from './settings.js'

// The workbench, library and same-pose sensitivity probe use one solver.
// The latter can perturb the captured positions without evaluating the rig again.
export async function bakeCache(cache, camera, options, diagnostic, progress = () => {}) {
  const settings = { ...defaults, ...options, frames: cache.positions.length }
  const { size: n, frames: T, outline, protect, edgeStrength } = settings
  if (!Number.isFinite(edgeStrength) || edgeStrength < 0 || edgeStrength > 100)
    throw new Error('边缘稳定强度应在 0 到 100 之间')
  const fit = fitRegions(cache, camera, n)
  const pass = cacheRaster(cache, fit, camera, n, 4)
  const raw = [],
    projected = [],
    weight = new Uint32Array(fit.groups + 1)
  for (let t = 0; t < T; t++) {
    pass.project(t)
    const frame = pass.raster(false)
    raw.push(frame)
    projected.push(pass.raster(true))
    for (const id of frame.owner) if (id) weight[id - 1]++
    progress(0.15 + (0.55 * (t + 1)) / T)
  }
  const ref = weight.indexOf(Math.max(...weight))
  const context = { tracks: fit.tracks, n, outline, diagnostic }
  const result = {
    raw: renderFrames(raw, context),
    offsets: fit.tracks.map((f) => f[ref]),
    groups: fit.groups,
    coverage: fit.coverage,
    vertices: cache.count,
    bytes: cache.bytes,
    n,
    T,
    diagnostic,
  }
  const recovery = protect
    ? recover(cache, camera, n, fit, projected)
    : { base: projected, info: { reason: 'disabled', detected: [] } }
  progress(0.92)
  result.recovery = recovery.info
  const { base, candidate } = recovery
  const output = { ...context, edgeStrength }
  const original = renderFrames(base, output)
  result.stable = original
  if (candidate) {
    const alternative = renderFrames(candidate, output)
    if (
      recovery.scope === 'loop' &&
      alternative.frames.every((f, t) => f.pixels.every((v, k) => v === original.frames[t].pixels[k]))
    ) {
      result.recovery = { reason: 'identical', detected: recovery.info.detected }
    } else {
      const review = await makeReview(settings, recovery, original, alternative)
      if (settings.review) review.events = choicesFor(review, settings.review)
      const samples = selectedSamples({ ...recovery, events: review.events })
      result.review = review
      result.alternatives = { base, candidate, context: output }
      result.stable =
        samples === base ? original : samples === candidate ? alternative : renderFrames(samples, output)
    }
  }
  if (settings.review && !result.review) throw new Error('当前动画没有可复核的形变片段')
  return result
}

export async function bake(options, progress = () => {}) {
  const world = await makeScene(options)
  const cache = captureGeometry(world, options.frames, (v) => progress(v * 0.12))
  const result = await bakeCache(cache, world.camera, options, world.diagnostic, progress)
  const { clip, clips, duration, auto } = world
  return { ...result, clip, clips, duration, auto }
}
