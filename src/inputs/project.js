import { timeline } from '../timing.js'
import { format, sizes, checkSheet } from '../settings.js'
import { readGLB } from './glb.js'
import { captureBytes } from './cache.js'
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
  fields(item, ['id', 'clip', 'loop', 'frames', 'includeEnd', 'sourceSeconds', 'durationsUs', 'review'])
  const { id, clip, loop, frames = format.frames } = item
  checkId(id)
  if (typeof loop !== 'boolean')
    throw Error('动作文件未提供可靠的循环标记，请确认可首尾相接时填 loop: true，单次填 false')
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
  return { id, clipIndex, name, loop, frames, duration }
}

// Preflight and production use the very same selection, clock and view.
export async function planProject(project, file) {
  fields(project, ['source', 'size', 'direction', 'actions', 'framing', 'pivot', 'outline'])
  const { size = format.size, direction = { id: 'main', yaw: -0.25, pitch: 0.12 } } = project
  fields(direction, ['id', 'yaw', 'pitch'])
  checkId(direction.id)
  const { yaw, pitch } = direction
  if (![yaw, pitch].every(Number.isFinite)) throw Error('yaw 和 pitch 需要有限弧度值')
  if (!sizes.includes(size)) throw Error('size 可选 ' + sizes)
  const { framing: locked, pivot = [0, 0, 0], outline = false } = project
  const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  if (!vector(pivot)) throw Error('pivot 需指定三个有限的模型空间坐标')
  if (typeof outline !== 'boolean') throw Error('outline 应为布尔值')
  if (locked !== undefined) {
    fields(locked, ['yaw', 'pitch', 'extent', 'offset', 'size', 'sourceHash'])
    if (
      locked.yaw !== yaw ||
      locked.pitch !== pitch ||
      locked.size !== size ||
      !vector(locked.offset) ||
      !Number.isFinite(locked.extent) ||
      locked.extent <= 0
    )
      throw Error('锁定取景需匹配原方向、尺寸和有效范围，请重新确认 framing')
  }
  if (!Array.isArray(project.actions) || !project.actions.length) throw Error('actions 至少需要一个动作')
  const { scene, animations } = await readGLB(file)
  const digest = await crypto.subtle.digest('SHA-256', file)
  const sourceHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  if (locked && sourceHash !== locked.sourceHash)
    throw Error('源文件已变更或取景缺少源标识，锁定构图与复核失效。移除 framing 与动作 review 后重新确认')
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
      if (
        item.review !== undefined &&
        (item.review?.id !== action.id ||
          item.review.direction !== direction.id ||
          !item.review.signature ||
          !Array.isArray(item.review.events))
      )
        throw Error('复核决定与动作或方向不匹配，请重新判断')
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
  checkSheet(size, total)
  for (const [i, a] of actions.entries()) {
    try {
      a.plan = timeline(a.duration, { ...project.actions[i], frames: a.frames })
      a.durationUs = a.plan.durationUs
    } catch (error) {
      errors.push({ id: a.id, error: error.message })
    }
  }
  if (errors.length) return { ok: false, actions, errors }
  const selections = actions.map(({ clipIndex, frames, plan, id }) => ({
    clip: animations[clipIndex],
    frames,
    plan,
    id,
  }))
  const shot = frameAnimations(scene, [yaw, pitch], selections, { locked, size, outline })
  const framing = { ...shot.framing, size, sourceHash }
  const anchor = { point: pivot, canvas: canvasReference(framing, size, pivot).origin }
  return {
    ok: true,
    size,
    direction,
    framing,
    locked: !!locked,
    outline,
    pivot: anchor,
    ...canvasReference(framing, size),
    actions,
    errors,
  }
}
