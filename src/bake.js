import { makeScene } from './scene.js'
import { makeRaster, cacheRaster } from './raster.js'
import { captureGeometry } from './cache.js'
import { fitRegions } from './rigid.js'
import { proposeBursts } from './bursts.js'
import { proposeContinuity } from './continuity.js'
import { makeReview, applyReview } from './review.js'
import { recover } from './recovery.js'
import { annotateVisor } from './fixtures/pulse.js'

// Exact two-state dynamic programming on a closed loop. c[t] is the fraction
// of this cell covered by visible geometry. No history can paint empty cells.
export function solveLoop(c, penalty) {
  const T = c.length,
    prev = new Uint8Array(2 * T),
    result = new Uint8Array(T)
  let best = Infinity
  for (const first of [1, 0]) {
    let a = first || c[0] >= 0.94 ? Infinity : c[0]
    let b = !first || c[0] <= 0.06 ? Infinity : 1 - c[0]
    for (let t = 1; t < T; t++) {
      const from0 = a > b + penalty,
        from1 = b <= a + penalty
      prev[2 * t] = +from0
      prev[2 * t + 1] = +from1
      const newA = c[t] >= 0.94 ? Infinity : c[t] + (from0 ? b + penalty : a)
      b = c[t] <= 0.06 ? Infinity : 1 - c[t] + (from1 ? b : a + penalty)
      a = newA
    }
    for (const last of [1, 0]) {
      const cost = (last ? b : a) + (first === last ? 0 : penalty)
      if (cost >= best) continue
      best = cost
      result[T - 1] = last
      for (let t = T - 1; t > 0; t--) result[t - 1] = prev[t * 2 + result[t]]
    }
  }
  return result
}
export function temporal(samples, tracks, n, penalty) {
  const masks = samples.map((s) => Uint8Array.from(s.cover, (v) => v >= 0.5))
  if (!penalty) return masks
  const seen = new Set(),
    T = samples.length,
    c = new Float32Array(T),
    pos = new Int32Array(T)
  for (let t = 0; t < T; t++) {
    const { cover, owner } = samples[t]
    for (let k = 0; k < n * n; k++) {
      if (cover[k] <= 0.06 || cover[k] >= 0.94) continue
      const id = owner[k] - 1
      const x = (k % n) - tracks[t][id].x,
        y = Math.floor(k / n) - tracks[t][id].y
      const key = id + ',' + x + ',' + y
      if (seen.has(key)) continue
      seen.add(key)
      for (let i = 0; i < T; i++) {
        const a = x + tracks[i][id].x,
          b = y + tracks[i][id].y,
          q = b * n + a
        const visible = a >= 0 && b >= 0 && a < n && b < n && samples[i].owner[q] === id + 1
        pos[i] = visible ? q : -1
        c[i] = visible ? samples[i].cover[q] : 0
      }
      const selected = solveLoop(c, penalty)
      for (let i = 0; i < T; i++) if (pos[i] !== -1) masks[i][pos[i]] = selected[i]
    }
  }
  return masks
}

export function paint(color, mask, n, outline) {
  const pixels = new Uint32Array(n * n)
  for (let k = 0; k < n * n; k++) {
    if (mask[k]) pixels[k] = color[k]
    else if (
      outline &&
      ((k % n && mask[k - 1]) || (k % n < n - 1 && mask[k + 1]) || mask[k - n] || mask[k + n])
    )
      pixels[k] = 0xff251827
  }
  return pixels
}

// Test each foreground cell in the moving coordinates of its owner, in both
// directions. Count entering and vacated screen locations, not surface swaps
// underneath an opaque silhouette. The highlight always uses current coordinates.
function finish(samples, masks, tracks, n, outline) {
  let sum = 0,
    clipped = false
  const frames = samples.map(({ color, owner, regions }, i) => {
    const startSum = sum
    let edge = false
    // Optional independent reference IDs allow A/B/C to share a measurement.
    const label = regions || owner
    const j = (i + samples.length - 1) % samples.length
    const mask = masks[i],
      prev = masks[j],
      diff = new Uint8Array(n * n)
    const shifts = tracks[i].map(({ x, y }, id) => [x - tracks[j][id].x, y - tracks[j][id].y])
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = y * n + x
        if (mask[k]) {
          const [dx, dy] = shifts[label[k] - 1]
          const a = x - dx,
            b = y - dy
          if (a < 0 || a >= n || b < 0 || b >= n || !prev[b * n + a]) diff[k] = 1
          if (x === 0 || x === n - 1 || y === 0 || y === n - 1) edge = true
        }
        if (prev[k]) {
          const [dx, dy] = shifts[(samples[j].regions || samples[j].owner)[k] - 1]
          const a = x + dx,
            b = y + dy
          if (a < 0 || a >= n || b < 0 || b >= n) sum++
          else if (!mask[b * n + a]) diff[b * n + a] = 1
        }
      }
    for (const v of diff) sum += v
    clipped ||= edge
    return { pixels: paint(color, mask, n, outline), diff, changed: sum - startSum, clipped: edge }
  })
  return { frames, mean: sum / samples.length, clipped }
}

export async function bake(options, onProgress = () => {}) {
  if (options.compare) return compare(options, onProgress)
  const { size: n, frames: T, compensate, optimize, strength, outline } = options
  const world = await makeScene(options)
  const r = makeRaster(world, n, 4, T)
  const raw = [],
    adjusted = [],
    tracks = [],
    weight = new Uint32Array(r.groups.length)
  for (let i = 0; i < T; i++) {
    r.project(i)
    const sample = r.raster(false)
    raw.push(sample)
    adjusted.push(compensate ? r.raster(true) : sample)
    tracks.push(r.groups.map((g) => ({ x: g.x, y: g.y })))
    for (const id of sample.owner) if (id) weight[id - 1]++
    onProgress((i + 1) / (T + 1))
  }
  const ref = weight.indexOf(Math.max(...weight)),
    offsets = tracks.map((f) => f[ref])
  const basic = temporal(raw, tracks, n, 0)
  const stable = temporal(adjusted, tracks, n, optimize ? strength * 0.004 : 0)
  const a = finish(raw, basic, tracks, n, outline)
  const b = finish(adjusted, stable, tracks, n, outline)
  return {
    a,
    b,
    offsets,
    groups: weight.length,
    triangles: r.triangles,
    n,
    T,
    deformed: r.deformed,
    clip: world.clip,
    clips: world.clips,
    duration: world.duration,
    auto: world.auto,
  }
}

// The raw and compensated images share a sampled vertex stream. C remains
// a separate control and never participates in fitting or rendering B.
export async function compare(options, progress = () => {}) {
  const { size: n, frames: T, outline, compensate = true, optimize = true, strength = 60 } = options
  const world = await makeScene(options)
  const cache = captureGeometry(world, T, (v) => progress(v * 0.12))
  const fit = fitRegions(cache, world.camera, n)
  const stream = cacheRaster(cache, fit, world.camera, n, 4)
  const raw = [],
    projected = [],
    weight = new Uint32Array(fit.groups + 1)
  for (let i = 0; i < T; i++) {
    stream.project(i)
    const base = stream.raster(false)
    raw.push(base)
    projected.push(stream.raster(true))
    for (const id of base.owner) if (id) weight[id - 1]++
    progress(0.15 + (0.55 * (i + 1)) / T)
  }
  const ref = weight.indexOf(Math.max(...weight))
  function output(samples) {
    // No temporal mask or frame filtering in either A or B.
    const masks = samples.map((s) => Uint8Array.from(s.cover, (v) => v >= 0.5))
    return finish(samples, masks, fit.tracks, n, outline)
  }
  const a = output(raw),
    b = output(projected)
  const start = performance.now()
  const recovery = recover(cache, world.camera, n, fit, projected)
  const b2 = recovery.samples === projected ? b : output(recovery.samples)
  // Diagnostics use fixed B1 motion coordinates for scoring; overlays show
  // the actual regions used in each image, including B1 on protected frames.
  if (b2 !== b) {
    for (let i = 0; i < T; i++) {
      b2.frames[i].labels = recovery.samples[i].owner
      b2.frames[i].groupCount = recovery.samples[i] === projected[i] ? fit.groups : recovery.fit.groups
    }
  }
  const elapsedMs = performance.now() - start
  for (let i = 0; i < T; i++) {
    b.frames[i].labels = projected[i].owner
    a.frames[i].labels = raw[i].owner
  }
  if (world.diagnostic) {
    for (const stream of new Set([a, b, b2])) annotateVisor(stream, world.diagnostic, n)
  }
  const result = {
    a,
    b, // original API name for B1
    b1: b,
    b2,
    diagnostic: world.diagnostic,
    recovery: { ...recovery.info, elapsedMs, groups: recovery.fit.groups, coverage: recovery.fit.coverage },
    offsets: fit.tracks.map((f) => f[ref]),
    groups: fit.groups,
    vertices: cache.count,
    bytes: cache.bytes,
    coverage: fit.coverage,
    triangles: cache.triangles,
    n,
    T,
    clip: world.clip,
    clips: world.clips,
    duration: world.duration,
    auto: world.auto,
  }
  const phaseStart = performance.now()
  const legacy = proposeContinuity(cache, world.camera, n, fit, recovery)
  result.b24 = b2
  result.b25 = b2
  result.continuityMs = performance.now() - phaseStart

  // Each review has exactly one comparison base. Preserve the v1 identity
  // for all old sparse clips. A new loop decision can never rewrite B2.4.
  const burstStart = performance.now()
  const burst = proposeBursts(cache, world.camera, n, fit, recovery)
  const extended = burst.reason === 'proposed'
  result.bursts = extended
    ? { reason: burst.reason, groups: burst.groups, coverage: burst.coverage }
    : { reason: burst.reason }
  const events = extended ? [burst.event] : legacy.events
  if (events.length) {
    const corrected = extended ? burst.samples : legacy.samples
    const candidate = output(corrected)
    for (const [i, frame] of candidate.frames.entries()) {
      const sample = corrected[i]
      frame.labels = sample.owner
      frame.groupCount =
        sample.groupCount ??
        (sample === projected[i] ? fit.groups : extended ? burst.groups : recovery.fit.groups)
      if (sample.groupCount) frame.unassigned = fit.groups + 1
    }
    if (world.diagnostic) annotateVisor(candidate, world.diagnostic, n)
    // Retain new buffers only for changed samples and their outgoing diffs.
    for (let i = 0; i < T; i++) {
      if (corrected[i] !== recovery.samples[i]) continue
      if (corrected[(i + T - 1) % T] === recovery.samples[(i + T - 1) % T]) candidate.frames[i] = b2.frames[i]
      else candidate.frames[i].pixels = b2.frames[i].pixels
    }
    if (
      extended &&
      candidate.frames.every((f, t) => f.pixels.every((v, k) => v === b2.frames[t].pixels[k]))
    ) {
      result.bursts.reason = 'identical'
    } else {
      result.candidate = candidate
      result.review = await makeReview(options, events, b2, candidate, extended)
      applyReview(result, options.review ?? result.review)
    }
  }
  if (options.review && !result.review) throw new Error('当前动画没有可复核的形变片段')
  const elapsed = performance.now() - burstStart
  if (legacy.events.length) result.continuityMs += elapsed
  result.bursts.elapsedMs = legacy.events.length ? 0 : elapsed
  if (options.control === false) return result
  const control = makeRaster(world, n, 4, T, fit.faces)
  const samples = [],
    tracks = []
  for (let i = 0; i < T; i++) {
    control.project(i)
    samples.push(control.raster(compensate))
    tracks.push(control.groups.map((g) => ({ x: g.x, y: g.y })))
    progress(0.7 + (0.28 * (i + 1)) / T)
  }
  const masks = temporal(samples, tracks, n, optimize ? strength * 0.004 : 0)
  result.c = finish(samples, masks, fit.tracks, n, outline)
  for (let i = 0; i < T; i++) result.c.frames[i].labels = samples[i].regions
  if (world.diagnostic) annotateVisor(result.c, world.diagnostic, n)
  result.deformed = control.deformed
  result.controlGroups = control.groups.length
  return result
}
