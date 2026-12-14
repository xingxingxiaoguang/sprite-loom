// This is a synthetic input fixture. Neither the frame number, the origin
// nor the face crop is available to any of the motion fitting algorithms.
export function squeezeX(px, py, origin, { scope = 'head', amount = 0.01 } = {}) {
  const x = px - origin.x,
    y = py - origin.y + 19
  let weight = Math.max(0, Math.min(1, (y - 24) / 4))
  if (scope === 'cheek') weight *= Math.exp(-((x - 7) ** 2) / 70 - (y - 33) ** 2 / 50)
  return px - x * amount * weight
}

export function torsoReference(world, frames, n) {
  const origins = Array.from({ length: frames }, (_, t) => {
    world.pose(t / frames)
    return world.root.children[0].position.clone()
  })
  return { origins, offsets: projectOrigins(origins, world.camera, n) }
}

export function projectOrigins(origins, camera, n) {
  const zero = origins[0].clone().project(camera)
  return origins.map((o) => {
    const d = o.clone().project(camera).sub(zero)
    return { x: Math.round((d.x * n) / 2), y: Math.round((-d.y * n) / 2) }
  })
}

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

// Scoring takes place only after every pixel of this stream is final.
export function annotateVisor(stream, { hits, offsets }, n) {
  const masks = stream.frames.map((frame) => {
    frame.visorDiff = new Uint8Array(n * n)
    return frame.visorDiff
  })
  const changes = visorChanges(stream.frames, offsets, n, masks)
  const T = changes.length
  const clean = changes.filter((_, i) => !hits.includes(i) && !hits.includes((i + T - 1) % T))
  const mean = (values) => values.reduce((s, x) => s + x, 0) / values.length
  stream.visor = { mean: mean(changes), normal: mean(clean), pairs: clean.length, changes }
}

// Workbench stress scenes. Evaluate the same world-space perturbation on
// the live Three meshes as on the cached test input, so C sees it too.
export const burstActions = ['bursts', 'split6', 'hold', 'hold6']
export const demoActions = ['pulse', 'cheek', 'seam', 'duet', ...burstActions]
export function burstFrames(action, frames) {
  const quarter = Math.floor(frames / 4)
  const count = quarter + (action === 'bursts' || action === 'hold' ? 1 : 0)
  const first = Math.ceil(quarter / 2)
  const split = action === 'bursts' || action === 'split6'
  return Array.from({ length: count }, (_, i) =>
    split && i >= first ? Math.floor(frames / 2) + i - first : i + 1,
  )
}
export function withPulse(world, action, frames, n) {
  const accents = Array.from(
    { length: Math.min(3, Math.floor(frames / 4) - 1) },
    (_, i) => Math.floor((frames * 5) / 8) - 1 + i,
  )
  const hits = burstActions.includes(action)
    ? burstFrames(action, frames)
    : action === 'duet'
      ? [Math.floor(frames / 6), ...accents]
      : action === 'seam'
        ? [frames - 1, 0, 1]
        : action === 'cheek'
          ? [8, 9, 10]
          : [8]
  const opts = { scope: action === 'cheek' ? 'cheek' : 'head' }
  const { origins, offsets } = torsoReference(world, frames, n)
  const meshes = []
  let origin
  world.scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    const original = obj.getVertexPosition
    const inverse = obj.matrixWorld.clone()
    meshes.push({ obj, inverse })
    obj.getVertexPosition = function (i, v) {
      original.call(obj, i, v)
      if (!origin) return v
      v.applyMatrix4(obj.matrixWorld)
      v.x = Math.fround(squeezeX(Math.fround(v.x), Math.fround(v.y), origin, opts))
      return v.applyMatrix4(inverse)
    }
  })
  function pose(u) {
    world.pose(u)
    const t = Math.round(u * frames) % frames
    opts.amount = action === 'duet' && accents.includes(t) ? 0.05 : 0.01
    origin = hits.includes(t) ? origins[t] : null
    if (origin) for (const { obj, inverse } of meshes) inverse.copy(obj.matrixWorld).invert()
  }
  return { ...world, pose, diagnostic: { offsets, hits } }
}
