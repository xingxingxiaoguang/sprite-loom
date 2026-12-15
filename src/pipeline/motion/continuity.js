import { neighbor } from '../../timing.js'
import { cacheRaster } from '../render/raster.js'

// Infer a single translation, never a new pose. The coordinate-wise median
// rejects local expression changes. Measure agreement in output pixels.
function estimate(members, anchor, current, pixel, axes, origin) {
  const values = new Float64Array(members.length)
  const delta = [0, 1, 2].map((axis) => {
    for (let i = 0; i < members.length; i++) {
      const k = members[i] * 3 + axis
      values[i] = (current[k] - anchor[k]) / pixel
    }
    values.sort()
    // Average the center pair so two equally moving islands cannot
    // masquerade as one supported translation.
    return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
  })
  const [x, y, z] = delta
  let support = 0,
    largest = 0
  for (const [i, v] of members.entries()) {
    let squared = 0
    for (let axis = 0; axis < 3; axis++) {
      const k = v * 3 + axis
      squared += ((current[k] - anchor[k]) / pixel - delta[axis]) ** 2
    }
    const residual = Math.sqrt(squared)
    values[i] = residual
    largest = Math.max(largest, residual)
    if (residual <= 0.025) support++
  }
  if (largest <= 0.025) return null // This group already had a rigid track.
  const scatter = values.sort()[values.length >> 1]
  const fraction = support / members.length
  // The clean reference may itself have a nonzero track when the loop
  // begins on an isolated pose. Recover the *continuous* reference first.
  const u = origin.x - origin.dx + axes[0] * x + axes[4] * y + axes[8] * z
  const v = origin.y - origin.dy - axes[1] * x - axes[5] * y - axes[9] * z
  // The rigid fit also requires six vertices. Relaxed proposals need
  // explicit review. 1/8 px is half a sample at 4x supersampling.
  const plausible = support >= 6 && fraction >= 0.1
  return {
    dx: Math.round(u) - u,
    dy: Math.round(v) - v,
    fraction,
    scatter,
    plausible,
    automatic: plausible && fraction >= 0.25 && scatter <= 0.125,
  }
}

// Keep original offsets for independent rotations and unsupported groups. Mark
// the proposed motion as one owner for the workbench overlay, while
// leaving the independent motion measurement labels intact.
function render(cache, camera, n, reference, fit, t, proposals, inner) {
  const ids = reference.ids.slice(),
    weights = reference.weights.slice(),
    faces = reference.faces.slice()
  const track = reference.tracks[t].slice()
  const replace = new Map()
  for (const p of proposals) {
    const id = track.length
    track.push(p)
    replace.set(p.group, id)
  }
  // A verified parent pivot shares the parent's translation; the rotated
  // vertices themselves still come from this exact pose.
  for (const [group, parent] of fit.follows.entries()) {
    if (!replace.has(parent)) continue
    replace.set(group, track.length)
    track.push(track[replace.get(parent)])
  }
  for (let k = 0; k < ids.length; k++) {
    const id = replace.get(fit.ids[k])
    if (id === undefined) continue
    ids[k] = id
    weights[k] = fit.weights[k]
  }
  for (let k = 0; k < faces.length; k++) {
    const id = replace.get(fit.faces[k])
    if (id !== undefined) faces[k] = id
  }
  const tracks = []
  tracks[t] = track
  const raster = cacheRaster(cache, { ids, weights, faces, tracks }, camera, n, 4, reference.faces, inner)
  raster.project(t)
  return { ...raster.raster(true), groupCount: track.length, unassigned: reference.groups + 1 }
}

// One event can straddle the last and first frames of a looping clip.
export function runs(indices, T, loop = true) {
  const set = new Set(indices)
  const groups = []
  if (set.size === T) return [Array.from({ length: T }, (_, i) => i)]
  for (const t of indices) {
    if (set.has(neighbor(t, -1, T, loop))) continue
    const frames = []
    for (let i = t; set.has(i); i = neighbor(i, 1, T, loop)) frames.push(i)
    groups.push(frames)
  }
  return groups
}

export function proposeContinuity(cache, camera, n, reference, recovery) {
  const { fit, firstClean } = recovery
  const members = fit.translationOnly.map((pure) => (pure ? [] : null))
  for (let k = 0; k < fit.ids.length; k++) members[fit.ids[k]]?.push(k)
  const pixel = (camera.right - camera.left) / (n * camera.zoom)
  const samples = recovery.samples.slice()
  const events = runs(recovery.detected, cache.positions.length, recovery.loop).map((indices) => {
    const evidence = []
    let available = true,
      automatic = true
    for (const t of indices) {
      const proposals = []
      for (const [group, vertices] of members.entries()) {
        if (!vertices?.length) continue
        const estimateForGroup = estimate(
          vertices,
          cache.positions[firstClean],
          cache.positions[t],
          pixel,
          camera.matrixWorldInverse.elements,
          fit.tracks[0][group],
        )
        if (!estimateForGroup) continue
        const { plausible, ...measurement } = estimateForGroup
        evidence.push({ frame: t + 1, group: group + 1, ...measurement, plausible })
        if (plausible) proposals.push({ ...measurement, group })
        if (!measurement.automatic) automatic = false
      }
      if (proposals.length)
        samples[t] = render(cache, camera, n, reference, fit, t, proposals, recovery.inner)
      else available = false
    }
    if (!available) for (const t of indices) samples[t] = recovery.samples[t]
    return {
      frames: indices.map((t) => t + 1),
      status: !available ? 'unavailable' : automatic ? 'auto' : 'review',
      evidence,
      choice: 'auto',
    }
  })
  return { samples, events }
}
