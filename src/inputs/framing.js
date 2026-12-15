import * as T from 'three'
import { timeline } from '../timing.js'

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
export function frameAnimations(scene, [yaw, pitch], selections, { locked, size, outline = false } = {}) {
  const camera = orientation(yaw, pitch)
  const local = camera.clone().invert()
  const box = new T.Box3(),
    v = new T.Vector3(),
    m = new T.Matrix4()
  const spans = []
  const border = outline ? 2 : 1
  const shift = locked && new T.Vector3().fromArray(locked.offset).applyMatrix4(local)
  const pose = new T.Box3()
  for (const { clip, frames, plan = timeline(clip.duration, { frames }), id = clip.name } of selections) {
    const action = poseSampler(scene, clip),
      sample = new T.Box3()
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
          throw Error(id + ' 第 ' + (i + 1) + ' 帧超出锁定取景，请扩大范围或移除 framing 重新构图')
      }
    }
    action.stop()
    const s = sample.getSize(new T.Vector3())
    spans.push(Math.max(s.x, s.y))
    box.union(sample)
  }
  const span = box.getSize(new T.Vector3())
  if (locked) return { framing: locked, spans }
  const margin = size ? Math.max(1.12, size / (size - 2 * border)) : 1.12
  const extent = Math.max(span.x, span.y) * margin
  if (!Number.isFinite(extent) || extent <= 0) throw Error('动作的投影范围无效')
  const offset = box.getCenter(new T.Vector3()).applyMatrix4(camera).negate().toArray()
  return { framing: { extent, offset, yaw, pitch }, spans }
}
