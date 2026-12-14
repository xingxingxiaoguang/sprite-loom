import * as T from 'three'
import { sampleTime } from '../timing.js'

// Measure the union of all projected poses for one camera orientation.
export function frameAnimations(data, [yaw, pitch], frames) {
  const dir = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  const camera = new T.Matrix4().lookAt(dir, new T.Vector3(), new T.Vector3(0, 1, 0))
  const local = camera.clone().invert()
  const box = new T.Box3(),
    v = new T.Vector3(),
    m = new T.Matrix4(),
    mixer = new T.AnimationMixer(data.scene)
  const spans = []
  for (const clip of data.animations) {
    const action = mixer.clipAction(clip).play(),
      sample = new T.Box3()
    for (let i = 0; i < frames; i++) {
      mixer.setTime(sampleTime(i, frames, clip.duration))
      data.scene.updateMatrixWorld(true)
      data.scene.traverseVisible((o) => {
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
  const offset = box.getCenter(new T.Vector3()).applyMatrix4(camera).negate().toArray()
  return { framing: { extent, offset, yaw, pitch }, spans }
}
