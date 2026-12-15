import { readFileSync, existsSync, statSync } from 'node:fs'
import { resolve, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { library } from '../library/paths.js'
import { samples, actionsFor } from '../../src/samples/catalog.js'
import { readGLB, surfaceRef } from '../../src/inputs/glb.js'

let entries
function libraryEntries() {
  const file = library + 'index.json'
  if (!entries) entries = existsSync(file) ? JSON.parse(readFileSync(file)) : []
  return entries
}
export function list(query = '') {
  const matches = (...values) => values.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const sources = []
  for (const [model, { label }] of Object.entries(samples)) {
    const source = 'sample:' + model,
      actions = actionsFor(model)
    if (matches(source, label, ...Object.keys(actions), ...Object.values(actions)))
      sources.push({ source, label, actions })
  }
  for (const { id, label, ratio, kind, theme, clips } of libraryEntries()) {
    const source = 'library:' + id
    const found = matches(source, label, kind, theme, ratio)
      ? clips
      : clips.filter((c) => matches(c.name, c.label, c.tag))
    if (found.length) sources.push({ source, label, kind, theme, ratio, clips: found.map((c) => c.name) })
  }
  return { libraryReady: libraryEntries().length > 0, sources }
}

export function glbBytes(file) {
  if (!/\.glb$/i.test(file) || statSync(file).size > 24 * 1024 * 1024)
    throw Error('请使用不超过 24 MiB 的自包含 GLB')
  return new Uint8Array(readFileSync(file)).buffer
}
function clipsIn(data) {
  return data.animations.map((c, i) => ({ name: c.name || '动画 ' + (i + 1), duration: c.duration }))
}
export async function inspect(file) {
  const bytes = glbBytes(file)
  const data = await readGLB(bytes)
  const sourceHash = createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
  const surfaces = []
  data.scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    for (const material of [obj.material].flat()) {
      const { mesh, material: id } = surfaceRef(data.parser, obj, material)
      if (id === undefined || !material.map?.isDataTexture) continue
      const { width, height } = material.map.image
      surfaces.push({ mesh, name: obj.name, material: id, size: [width, height] })
    }
  })
  return { source: resolve(file), sourceHash, surfaces, clips: clipsIn(data) }
}

export async function resolveInput({ source, clip, action = 'motion' }, base) {
  if (typeof source !== 'string' || !source) throw Error('需要 source。用 list 查看可用输入')
  if (typeof action !== 'string') throw Error('action 请填写样例动作名')
  if (source.startsWith('sample:')) {
    const model = source.slice(7)
    if (!Object.hasOwn(samples, model) || !Object.hasOwn(actionsFor(model), action))
      throw Error('未找到该样例或动作')
    if (clip !== undefined) throw Error('样例请使用 action，移除 clip')
    return { options: { model, action }, source }
  }
  let entry
  if (source.startsWith('library:')) {
    entry = libraryEntries().find((e) => 'library:' + e.id === source)
    if (!entry) throw Error('未找到库内角色，请用 list 核对 ID 和初始化状态')
  }
  if (action !== 'motion') throw Error('GLB 通过 clip 选择内置动作')
  const path = entry ? library + entry.id + '.glb' : resolve(base, source)
  const file = glbBytes(path)
  if (entry && createHash('sha256').update(new Uint8Array(file)).digest('hex') !== entry.assetHash)
    throw Error('模型与角色索引不匹配')
  let clipIndex = clip ?? 0
  if (typeof clipIndex === 'string') {
    const clips = entry?.clips ?? clipsIn(await readGLB(file))
    const matches = clips.flatMap((c, i) => (c.name === clipIndex ? [i] : []))
    if (matches.length !== 1) throw Error('动作名不存在或不唯一，请核对名称或改用从 0 开始的序号')
    clipIndex = matches[0]
  }
  if (!Number.isSafeInteger(clipIndex) || clipIndex < 0) throw Error('clip 请填写动作名或非负整数')
  return {
    entry,
    asset: basename(path),
    source: entry ? source : path,
    options: {
      model: 'glb',
      action,
      file,
      clipIndex,
      loop: entry?.clips[clipIndex]?.loop,
      ...(entry ? { framing: entry.framing } : {}),
    },
  }
}
