import * as THREE from 'three'

export function createWorld(obj, action) {
  const { root, animate, yaw, pitch, center, extent } = obj
  const scene = new THREE.Scene()
  scene.add(root)
  const camera = new THREE.OrthographicCamera(
    -extent / 2,
    extent / 2,
    extent / 2,
    -extent / 2,
    0.001,
    extent * 12,
  )
  camera.position
    .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    .multiplyScalar(extent * 4)
  camera.position.y += center
  camera.lookAt(0, center, 0)
  camera.updateMatrixWorld()
  function pose(u, seconds) {
    const t = u * (2 * Math.PI)
    animate(action === 'motion' ? t : 0, seconds)
    if (action === 'turn') root.rotation.y = t
    if (action === 'drift' || (obj.auto && !obj.clip && action === 'motion')) {
      const unit = obj.auto?.extent ?? extent
      root.position.set(unit * 0.05 * Math.sin(t), unit * 0.038 * Math.sin(2 * t), 0)
    }
    scene.updateMatrixWorld(true)
  }
  return {
    scene,
    root,
    surfaceRef: obj.surfaceRef,
    camera,
    pose,
    clip: obj.clip,
    clips: obj.clips,
    duration: obj.duration,
    timeline: obj.timeline,
    auto: obj.auto,
  }
}
