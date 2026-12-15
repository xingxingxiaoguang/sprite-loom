import * as T from 'three'
import { sampleTime } from '../timing.js'

function orientation(yaw, pitch) {
  const dir = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  return new T.Matrix4().lookAt(dir, new T.Vector3(), new T.Vector3(0, 1, 0))
}

// Continuous canvas coordinates of the unanimated GLB origin. Keep the
// authored translation in the pictures instead of tracking a moving bone.
export function canvasReference({ offset, extent, yaw, pitch }, size) {
  const p = new T.Vector3().fromArray(offset).applyMatrix4(orientation(yaw, pitch).invert())
  const pixelsPerUnit = size / extent
  return { pixelsPerUnit, origin: [size / 2 + p.x * pixelsPerUnit, size / 2 - p.y * pixelsPerUnit] }
}

// Measure only the selected poses, including each clip's own sample count.
export function frameAnimations(scene, [yaw, pitch], selections) {
  const camera = orientation(yaw, pitch)
  const local = camera.clone().invert()
  const box = new T.Box3(),
    v = new T.Vector3(),
    m = new T.Matrix4(),
    mixer = new T.AnimationMixer(scene)
  const spans = []
  for (const { clip, frames } of selections) {
    const action = mixer.clipAction(clip).play(),
      sample = new T.Box3()
    for (let i = 0; i < frames; i++) {
      mixer.setTime(sampleTime(i, frames, clip.duration))
      scene.updateMatrixWorld(true)
      scene.traverseVisible((o) => {
        if (!o.isMesh) return
        m.multiplyMatrices(local, o.matrixWorld)
        for (let j = 0; j < o.geometry.attributes.position.count; j++) {
          o.getVertexPosition(j, v).applyMatrix4(m)
          sample.expandByPoint(v)
        }
      })
    }
    action.stop()
    const s = sample.getSize(new T.Vector3())
    spans.push(Math.max(s.x, s.y))
    box.union(sample)
  }
  const span = box.getSize(new T.Vector3())
  const extent = Math.max(span.x, span.y) * 1.12
  if (!Number.isFinite(extent) || extent <= 0) throw Error('动作的投影范围无效')
  const offset = box.getCenter(new T.Vector3()).applyMatrix4(camera).negate().toArray()
  return { framing: { extent, offset, yaw, pitch }, spans }
}
