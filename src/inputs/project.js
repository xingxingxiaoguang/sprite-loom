import { format, sizes, sheetLayout } from '../settings.js'
import { readGLB } from './glb.js'
import { bufferLimit, captureBytes } from './cache.js'
import { canvasReference, frameAnimations } from './framing.js'

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('工程、方向与动作均应为对象')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error('未知字段 ' + key)
}
function checkId(id) {
  if (typeof id !== 'string' || !/^[-_\p{L}\p{N}]{1,80}$/u.test(id))
    throw Error('id 只允许 1–80 个字母、汉字、数字、横线或下划线')
}

function select(animations, item) {
  fields(item, ['id', 'clip', 'loop', 'frames'])
  const { id, clip, loop, frames = format.frames } = item
  checkId(id)
  if (typeof loop !== 'boolean') throw Error('请明确指定 loop 为 true 或 false')
  if (!Number.isSafeInteger(frames) || frames <= 0) throw Error('frames 应为正整数')
  let clipIndex = clip
  if (typeof clip === 'string') {
    const matches = animations.flatMap((c, i) => (c.name === clip ? [i] : []))
    if (!clip || matches.length !== 1) throw Error('动作名不存在或不唯一，请核对名称或改用序号')
    clipIndex = matches[0]
  }
  if (!Number.isSafeInteger(clipIndex) || clipIndex < 0 || clipIndex >= animations.length)
    throw Error('clip 需要原动作名或从 0 开始的有效序号')
  const { name, duration } = animations[clipIndex]
  const durationUs = Math.round(duration * 1e6)
  if (!Number.isSafeInteger(durationUs) || durationUs < frames) throw Error('动作时长无法分配给这些帧')
  return { id, clipIndex, name, loop, frames, duration, durationUs }
}

// Preflight and production use the very same selection, clock and view.
export async function planProject(project, file) {
  fields(project, ['source', 'size', 'direction', 'actions'])
  const { size = format.size, direction = { id: 'main', yaw: -0.25, pitch: 0.12 } } = project
  fields(direction, ['id', 'yaw', 'pitch'])
  checkId(direction.id)
  const { yaw, pitch } = direction
  if (![yaw, pitch].every(Number.isFinite)) throw Error('yaw 和 pitch 需要有限弧度值')
  if (!sizes.includes(size)) throw Error('size 可选 ' + sizes)
  if (!Array.isArray(project.actions) || !project.actions.length) throw Error('actions 至少需要一个动作')
  const { scene, animations } = await readGLB(file)
  let vertices = 0
  scene.traverseVisible((node) => {
    if (node.isMesh) vertices += node.geometry.attributes.position.count
  })
  const actions = [],
    errors = [],
    ids = new Set()
  for (const item of project.actions) {
    try {
      const action = select(animations, item)
      captureBytes(vertices, action.frames)
      const key = action.id.normalize().toLowerCase()
      if (ids.has(key)) throw Error('重复动作 id')
      ids.add(key)
      actions.push(action)
    } catch (err) {
      errors.push({ id: item?.id, error: err.message })
    }
  }
  if (errors.length) return { ok: false, actions, errors }
  // An arbitrary frame count must be checked before evaluating all poses.
  const total = actions.reduce((sum, a) => sum + a.frames, 0)
  const { columns, rows } = sheetLayout(total)
  if (columns * rows * size * size * 4 > bufferLimit) throw Error('图集像素超过 192 MiB，请减少帧数或尺寸')
  const selections = actions.map(({ clipIndex, frames }) => ({ clip: animations[clipIndex], frames }))
  const { framing } = frameAnimations(scene, [yaw, pitch], selections)
  return { ok: true, size, direction, framing, ...canvasReference(framing, size), actions, errors }
}
