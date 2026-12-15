import * as T from 'three'
import { sizes } from '../settings.js'

export const defaultDirection = Object.freeze({ id: 'main', yaw: -0.25, pitch: 0.12 })

// Three's default repeating action maps an exact end time to zero.
// Clamp once and allow a new seek even after a completed action.
export function poseSampler(scene, clip) {
  const mixer = new T.AnimationMixer(scene)
  const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1).play()
  action.clampWhenFinished = true
  return {
    seek(t) {
      action.paused = false
      mixer.setTime(t)
    },
    stop() {
      action.stop()
    },
  }
}

function orientation(yaw, pitch) {
  const dir = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  return new T.Matrix4().lookAt(dir, new T.Vector3(), new T.Vector3(0, 1, 0))
}

// Continuous canvas coordinates of the unanimated GLB origin. Keep the
// authored translation in the pictures instead of tracking a moving bone.
export function canvasReference({ offset, extent, yaw, pitch }, size, point = [0, 0, 0]) {
  const p = new T.Vector3()
    .fromArray(offset)
    .add(new T.Vector3().fromArray(point))
    .applyMatrix4(orientation(yaw, pitch).invert())
  const pixelsPerUnit = size / extent
  return { pixelsPerUnit, origin: [size / 2 + p.x * pixelsPerUnit, size / 2 - p.y * pixelsPerUnit] }
}

// Measure only the selected poses, including each clip's own sample count.
function measure(scene, { yaw, pitch, id: direction }, selections, { locked, size, outline }) {
  const camera = orientation(yaw, pitch)
  const local = camera.clone().invert()
  const box = new T.Box3(),
    v = new T.Vector3(),
    m = new T.Matrix4()
  const spans = [],
    poses = []
  const border = outline ? 2 : 1
  const shift = locked && new T.Vector3().fromArray(locked.offset).applyMatrix4(local)
  const pose = new T.Box3()
  for (const { clip, frames, plan, id } of selections) {
    const action = poseSampler(scene, clip),
      sample = new T.Box3(),
      range = new T.Box2()
    let first
    for (let i = 0; i < frames; i++) {
      action.seek(plan.sourceSeconds[i])
      scene.updateMatrixWorld(true)
      pose.makeEmpty()
      scene.traverseVisible((o) => {
        if (!o.isMesh) return
        m.multiplyMatrices(local, o.matrixWorld)
        for (let j = 0; j < o.geometry.attributes.position.count; j++) {
          o.getVertexPosition(j, v).applyMatrix4(m)
          pose.expandByPoint(v)
        }
      })
      if (pose.isEmpty()) throw Error(id + ' 第 ' + (i + 1) + ' 帧无可见几何体')
      // Measure each pose before accumulating its travel across the canvas.
      const dimensions = pose.getSize(v)
      if (!i) first = [dimensions.x, dimensions.y]
      range.expandByPoint(dimensions)
      sample.union(pose)
      if (locked) {
        pose.translate(shift)
        // Permit rounding in the inverse projection when locking the exact fit.
        const limit = locked.extent * (0.5 - border / size + 1e-12)
        const { min, max } = pose
        if (
          min.x < -limit ||
          min.y < -limit ||
          max.x > limit ||
          max.y > limit ||
          max.z >= 4 * locked.extent - 0.001 ||
          min.z <= -8 * locked.extent
        )
          throw Error(
            direction + ' ' + id + ' 第 ' + (i + 1) + ' 帧超出锁定取景，请扩大范围或移除 framing 重新构图',
          )
      }
    }
    action.stop()
    const s = sample.getSize(new T.Vector3())
    spans.push(Math.max(s.x, s.y))
    poses.push({ id, first, range })
    box.union(sample)
  }
  return { box, camera, spans, poses }
}

// Express each view in screen axes relative to the SAME model-space pivot.
// Their union gives a single scale and a single on-screen pivot. The original
// GLB origin may legitimately move on screen when the pivot is off axis.
export function frameAnimations(scene, directions, selections, { locked, size, outline, pivot, pixelsPerUnit }) {
  const anchor = new T.Vector3().fromArray(pivot)
  const union = new T.Box3()
  const centerOf = (offset, { yaw, pitch }) =>
    new T.Vector3().fromArray(offset).add(anchor).applyMatrix4(orientation(yaw, pitch).invert()).negate()
  const center = locked && centerOf(locked.offset, locked)
  const offsets = (camera, point) => point.clone().applyMatrix4(camera).add(anchor).negate().toArray()
  const shots = directions.map((direction, index) => {
    const { yaw, pitch } = direction
    const offset = locked && (index === 0 ? locked.offset : offsets(orientation(yaw, pitch), center))
    const shot = measure(scene, direction, selections, {
      locked: locked && { extent: locked.extent, offset },
      size,
      outline,
    })
    const localPivot = anchor.clone().applyMatrix4(shot.camera.clone().invert())
    union.union(shot.box.translate(localPivot.negate()))
    return { direction, ...shot }
  })
  const span = union.getSize(new T.Vector3())
  const border = outline ? 2 : 1
  const margin = Math.max(1.12, size / (size - 2 * border))
  const width = Math.max(span.x, span.y)
  const extent = locked?.extent ?? (pixelsPerUnit === undefined ? width * margin : size / pixelsPerUnit)
  if (!Number.isFinite(extent) || extent <= 0) throw Error('动作的投影范围无效')
  if (!locked && pixelsPerUnit !== undefined) {
    const minimum = Math.ceil(width * pixelsPerUnit - 1e-9) + 2 * border
    if (minimum > size) {
      const next = sizes.find((n) => n >= minimum)
      const advice = next ? '可用 size ' + next : '请降低 pixelsPerUnit 或调整构图'
      throw Error('当前像素密度至少需要 ' + minimum + ' px 的画布，' + advice)
    }
    if (span.z / 2 >= 4 * extent - 0.001)
      throw Error('当前像素密度下几何超出相机深度范围，请增大 size 或降低 pixelsPerUnit')
  }
  // Derive the other views from the serialized first offset in both paths.
  // Otherwise a lock can change the last bit and invalidate a genuine decision.
  const first = locked?.offset ?? offsets(shots[0].camera, union.getCenter(new T.Vector3()))
  const common = center ?? centerOf(first, directions[0])
  const toPx = (x) => x * (size / extent)
  return shots.map(({ direction: { id, yaw, pitch }, camera, spans, poses }, i) => {
    const framing = { extent, offset: i === 0 ? first : offsets(camera, common), yaw, pitch }
    const projected = poses.map(({ id, first, range: { min, max } }) => ({
      id,
      first: first.map(toPx),
      width: [min.x, max.x].map(toPx),
      height: [min.y, max.y].map(toPx),
    }))
    return { id, framing, spans, projected, origin: canvasReference(framing, size).origin }
  })
}
