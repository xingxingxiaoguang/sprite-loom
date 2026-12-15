import { cacheRaster } from './render/raster.js'
import { fitRegions } from './motion/rigid.js'
import { makeReview, choicesFor, selectedSamples } from './review.js'
import { recover } from './motion/recovery.js'
import { renderFrames } from './render/output.js'
import { defaults, innerStyle } from '../settings.js'

// The workbench, library and same-pose sensitivity probe use one solver.
// The latter can perturb the captured positions without evaluating the rig again.
export async function bakeCache(cache, camera, options, diagnostic, progress = () => {}) {
  const settings = { ...defaults, ...options, frames: cache.positions.length }
  const { size: n, frames: T, outline, protect, edgeStrength } = settings
  if (!Number.isFinite(edgeStrength) || edgeStrength < 0 || edgeStrength > 100)
    throw new Error('边缘稳定强度应在 0 到 100 之间')
  const style = innerStyle(settings)
  const inner = style.innerStrength && (style.innerDepth || style.innerCrease) ? style : null
  if (settings.details) cache = { ...cache, details: settings.details }
  const fit = fitRegions(cache, camera, n)
  const pass = cacheRaster(cache, fit, camera, n, 4, null, inner)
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
  const loop = options.loop === undefined ? settings.model !== 'glb' : options.loop === true
  const context = { loop, tracks: fit.tracks, n, outline, diagnostic }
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
    ? recover(cache, camera, n, fit, projected, inner, loop)
    : { base: projected, info: { reason: 'disabled', detected: [] } }
  progress(0.92)
  result.recovery = recovery.info
  const { base, candidate } = recovery
  const output = { ...context, edgeStrength, inner }
  const original = renderFrames(base, output)
  result.stable = original
  if (candidate) {
    const alternative = renderFrames(candidate, output)
    if (
      recovery.scope === 'clip' &&
      alternative.frames.every((f, t) => f.pixels.every((v, k) => v === original.frames[t].pixels[k]))
    ) {
      result.recovery = { reason: 'identical', detected: recovery.info.detected, runs: recovery.info.runs }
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
