import * as THREE from 'three'
import { cpuTextures } from './texture.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Scenes supply ordinary Three.js geometry, materials, transforms and one orthographic camera.
const tau = 2 * Math.PI
export async function readGLB(bytes) {
  // GLBs must be self-contained. Neither external textures nor remote buffers are fetched.
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (!/^(blob:|data:)/.test(url)) throw new Error('仅支持内嵌资源的 GLB')
    return url
  })
  const data = await new GLTFLoader(manager).register(cpuTextures).parseAsync(bytes, '')
  let count = 0
  data.scene.traverseVisible((o) => {
    if (o.isMesh) {
      if (o.isInstancedMesh) throw new Error('暂不支持实例网格，请先转成普通网格')
      count += (o.geometry.index || o.geometry.attributes.position).count / 3
    }
  })
  if (!count || count > 120000) throw new Error('需要包含 1 到 12 万个三角面的 GLB')
  return data
}
export async function fromGLB(bytes, tag, index, framing) {
  const data = await readGLB(bytes)
  const root = new THREE.Group()
  if (!Number.isSafeInteger(index) || index < 0) throw Error('动画序号无效')
  const clip = data.animations[index]
  if (!clip && index !== 0) throw Error('动画序号超出范围')
  const mixer = new THREE.AnimationMixer(data.scene)
  if (clip) mixer.clipAction(clip).play()
  const animate = (t) => {
    if (clip) mixer.setTime((clip.duration * t) / tau)
  }
  const boxAll = new THREE.Box3()
  for (let i = 0; i < (clip && tag === 'motion' ? 12 : 1); i++) {
    animate((i * tau) / 12)
    boxAll.union(new THREE.Box3().setFromObject(data.scene, true))
  }
  animate(0)
  const center = boxAll.getCenter(new THREE.Vector3())
  const size = boxAll.getSize(new THREE.Vector3())
  if (!Number.isFinite(center.x) || !(size.length() > 0)) throw new Error('模型范围无效')
  data.scene.removeFromParent()
  const auto = {
    offset: [-center.x, -center.y, -center.z],
    yaw: -0.25,
    pitch: 0.12,
    extent: Math.max(size.y + Math.hypot(size.x, size.z) * 0.14, Math.hypot(size.x, size.z)) * 1.22,
  }
  const view = framing ?? auto
  if (
    !Array.isArray(view.offset) ||
    view.offset.length !== 3 ||
    ![...view.offset, view.extent, view.yaw, view.pitch].every(Number.isFinite) ||
    view.extent <= 0
  )
    throw Error('角色取景数据无效')
  const offset = new THREE.Group()
  offset.position.set(...view.offset)
  root.add(offset)
  offset.add(data.scene)
  return {
    root,
    animate,
    center: 0,
    yaw: view.yaw,
    pitch: view.pitch,
    extent: view.extent,
    auto,
    duration: clip?.duration,
    clips: data.animations.map((a, i) => a.name || '动画 ' + (i + 1)),
    clip: clip?.name || Boolean(clip),
  }
}
