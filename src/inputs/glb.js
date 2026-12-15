import * as THREE from 'three'
import { poseSampler, frameAnimations, defaultDirection } from './framing.js'
import { timeline } from '../timing.js'
import { format } from '../settings.js'
import { bindDetails, sourceDigest } from './details.js'
import { cpuTextures } from './texture.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Scenes supply ordinary Three.js geometry, materials, transforms and one orthographic camera.
const tau = 2 * Math.PI
// Use the original GLB indices, never traversal order or a runtime UUID.
export function surfaceRef(parser, obj, material) {
  return {
    mesh: parser.associations.get(obj)?.meshes,
    material: parser.associations.get(material)?.materials,
  }
}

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
export async function fromGLB(bytes, tag, index, framing, options = format) {
  const data = await readGLB(bytes)
  const details =
    options.details === undefined ? null : bindDetails(data, options.details, await sourceDigest(bytes))
  const root = new THREE.Group()
  if (!Number.isSafeInteger(index) || index < 0) throw Error('动画序号无效')
  const clip = data.animations[index]
  if (!clip && index !== 0) throw Error('动画序号超出范围')
  const animated = clip && tag === 'motion'
  const plan = animated ? (options.timeline ?? timeline(clip.duration, options)) : undefined
  const sampler = clip && poseSampler(data.scene, clip)
  const animate = (t, seconds) => {
    if (clip) sampler.seek(seconds ?? (clip.duration * t) / tau)
  }
  // Animated previews use the same projected bounds as a one-action project.
  // For a supplied view the box is only a historical diagnostic. Static
  // turntables need the swept radius since they have no authored poses.
  const auto =
    plan && !framing
      ? frameAnimations(
          data.scene,
          [defaultDirection],
          [{ id: clip.name, clip, frames: options.frames, plan }],
          { size: options.size, outline: options.outline, pivot: [0, 0, 0] },
        )[0].framing
      : rotationBounds(data, plan, animate)
  data.scene.removeFromParent()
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
    surfaceRef: details ?? (options.traceSources ? (obj, m) => surfaceRef(data.parser, obj, m) : undefined),
    animate,
    center: 0,
    yaw: view.yaw,
    pitch: view.pitch,
    extent: view.extent,
    auto,
    duration: clip?.duration,
    timeline: plan,
    clips: data.animations.map((a, i) => a.name || '动画 ' + (i + 1)),
    clip: clip?.name || Boolean(clip),
  }
}

function rotationBounds(data, plan, animate) {
  const boxAll = new THREE.Box3()
  for (const seconds of plan?.sourceSeconds ?? [0]) {
    animate(0, seconds)
    boxAll.union(new THREE.Box3().setFromObject(data.scene, true))
  }
  animate(0)
  const center = boxAll.getCenter(new THREE.Vector3())
  const size = boxAll.getSize(new THREE.Vector3())
  if (!Number.isFinite(center.x) || !(size.length() > 0)) throw new Error('模型范围无效')
  return {
    offset: [-center.x, -center.y, -center.z],
    yaw: defaultDirection.yaw,
    pitch: defaultDirection.pitch,
    extent: Math.max(size.y + Math.hypot(size.x, size.z) * 0.14, Math.hypot(size.x, size.z)) * 1.22,
  }
}
