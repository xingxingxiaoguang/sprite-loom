import { timeline } from '../timing.js'
import { format, sizes, checkSheet } from '../settings.js'
import { bindDetails, sourceDigest } from './details.js'
import { readGLB } from './glb.js'
import { captureBytes } from './cache.js'
import { canvasReference, frameAnimations, defaultDirection } from './framing.js'

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('工程、方向与动作均应为对象')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error('未知字段 ' + key)
}
function checkId(id) {
  if (typeof id !== 'string' || !/^[-_\p{L}\p{N}]{1,80}$/u.test(id))
    throw Error('id 只允许 1–80 个字母、汉字、数字、横线或下划线')
}

function select(animations, item) {
  fields(item, ['id', 'clip', 'loop', 'frames', 'includeEnd', 'sourceSeconds', 'durationsUs', 'reviews'])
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
  fields(project, [
    'source',
    'size',
    'pixelsPerUnit',
    'direction',
    'actions',
    'framing',
    'pivot',
    'outline',
    'layout',
    'details',
  ])
  const { size = format.size, pixelsPerUnit, direction = defaultDirection } = project
  fields(direction, ['id', 'ids', 'yaw', 'pitch'])
  const { yaw, pitch } = direction
  const ids = direction.ids ?? [direction.id]
  if (
    direction.ids !== undefined &&
    (direction.id !== undefined || !Array.isArray(direction.ids) || ids.length !== 4)
  )
    throw Error('单方向用 id，四方向用四个依次相隔 90° 的 ids')
  ids.forEach(checkId)
  if (new Set(ids.map((id) => id.normalize().toLowerCase())).size !== ids.length)
    throw Error('方向 ID 不能重复')
  if (![yaw, pitch].every(Number.isFinite)) throw Error('yaw 和 pitch 需要有限弧度值')
  const directions = ids.map((id, i) => ({ id, yaw: yaw + (i * Math.PI) / 2, pitch }))
  if (
    ids.length === 4 &&
    (Math.abs(pitch) >= Math.PI / 2 ||
      directions.slice(1).some((d, i) => Math.abs(d.yaw - directions[i].yaw - Math.PI / 2) > 1e-10))
  )
    throw Error('四方向需要可区分 90° 步距的首向，俯仰角绝对值需小于 90°')
  const { layout = 'grid' } = project
  if (!['grid', 'rows', 'trim'].includes(layout)) throw Error('layout 可选 grid、rows 或 trim')
  if (!sizes.includes(size)) throw Error('size 可选 ' + sizes)
  if (
    pixelsPerUnit !== undefined &&
    (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0 || !Number.isFinite(12 * (size / pixelsPerUnit)))
  )
    throw Error('pixelsPerUnit 需要能形成有效取景范围的正数')
  const { framing: locked, pivot = [0, 0, 0], outline = false } = project
  const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  if (!vector(pivot)) throw Error('pivot 需指定三个有限的模型空间坐标')
  if (typeof outline !== 'boolean') throw Error('outline 应为布尔值')
  const orbit = ids.length > 1 ? { ids, pivot } : undefined
  if (locked !== undefined) {
    fields(locked, ['yaw', 'pitch', 'extent', 'offset', 'size', 'sourceHash', 'orbit'])
    if (
      locked.yaw !== yaw ||
      locked.pitch !== pitch ||
      locked.size !== size ||
      (orbit
        ? JSON.stringify(ids) !== JSON.stringify(locked.orbit?.ids) ||
          JSON.stringify(pivot) !== JSON.stringify(locked.orbit?.pivot)
        : locked.orbit !== undefined) ||
      !vector(locked.offset) ||
      !Number.isFinite(locked.extent) ||
      locked.extent <= 0
    )
      throw Error('锁定取景需匹配原方向、尺寸和有效范围，请重新确认 framing')
    if (pixelsPerUnit !== undefined && Math.abs(locked.extent * pixelsPerUnit - size) > size * 1e-12)
      throw Error('pixelsPerUnit 与锁定取景冲突，请核对密度或移除 framing 重新构图')
  }
  if (!Array.isArray(project.actions) || !project.actions.length) throw Error('actions 至少需要一个动作')
  const data = await readGLB(file)
  const { scene, animations } = data
  const sourceHash = await sourceDigest(file)
  if (project.details !== undefined) bindDetails(data, project.details, sourceHash)
  if (locked && sourceHash !== locked.sourceHash)
    throw Error('源文件已变更或取景缺少源标识，锁定构图与复核失效。移除 framing 与动作 reviews 后重新确认')
  let vertices = 0
  scene.traverseVisible((node) => {
    if (node.isMesh) vertices += node.geometry.attributes.position.count
  })
  const actions = [],
    errors = [],
    actionIds = new Set()
  for (const item of project.actions) {
    try {
      const action = select(animations, item)
      if (item.reviews !== undefined) {
        const seen = new Set()
        if (!Array.isArray(item.reviews)) throw Error('reviews 需要按方向提供决定')
        for (const review of item.reviews) {
          if (
            review?.id !== action.id ||
            !ids.includes(review.direction) ||
            seen.has(review.direction) ||
            !review.signature ||
            !Array.isArray(review.events)
          )
            throw Error('复核决定与动作或方向不匹配，请重新判断')
          seen.add(review.direction)
        }
      }
      captureBytes(vertices, action.frames)
      const key = action.id.normalize().toLowerCase()
      if (actionIds.has(key)) throw Error('重复动作 id')
      actionIds.add(key)
      actions.push(action)
    } catch (err) {
      errors.push({ id: item?.id, error: err.message })
    }
  }
  if (errors.length) return { ok: false, actions, errors }
  // An arbitrary frame count must be checked before evaluating all poses.
  const total = actions.reduce((sum, a) => sum + a.frames, 0)
  checkSheet(size, total * ids.length)
  if (layout === 'rows' && actions.some((a) => a.frames !== actions[0].frames))
    throw Error('rows 要求每个动作格数相同')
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
  const views = frameAnimations(scene, directions, selections, { locked, size, outline, pivot, pixelsPerUnit })
  const framing = { ...views[0].framing, size, sourceHash, ...(orbit && { orbit }) }
  const anchor = { point: pivot, canvas: canvasReference(framing, size, pivot).origin }
  return {
    ok: true,
    size,
    views,
    layout,
    framing,
    locked: !!locked,
    outline,
    pivot: anchor,
    ...canvasReference(framing, size),
    actions,
    errors,
  }
}
