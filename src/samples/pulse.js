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

const burstActions = ['bursts', 'split6', 'hold', 'hold6']
export const demoActions = ['pulse', 'cheek', 'seam', 'duet', ...burstActions]
function burstFrames(action, frames) {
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
  const bounds = [13, 20, 36, 31].map((v) => Math.round((v * n) / 64))
  return { ...world, pose, diagnostic: { label: '面罩', bounds, offsets, hits } }
}
