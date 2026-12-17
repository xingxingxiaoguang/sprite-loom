import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { resolveInput } from './sources.js'
import { planProject } from '../../src/inputs/project.js'
import { redrawProject } from '../../src/redraw.js'
import { colorStyle } from '../../src/pipeline/redraw/paint.js'
import { readGame } from '../../src/delivery/reader.js'

function fields(value, keys) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== 'object' ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw Error('支持字段 ' + keys.join('、'))
}

export async function redrawJob(path, destination) {
  const task = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
  fields(task, ['actors', 'palette', 'ramps', 'layers', 'compare'])
  const { actors, ramps, layers, compare = false } = task
  if (typeof compare !== 'boolean' || !Array.isArray(actors) || !actors.length)
    throw Error('需要 actors 列表，compare 为布尔值')
  const { palette } = colorStyle(task)
  const ids = new Set()
  for (const item of actors) {
    fields(item, ['id', 'title', 'project'])
    const { id, title, project } = item
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id.toLowerCase()))
      throw Error('角色 id 需唯一，仅允许英文、数字、横线和下划线')
    if (title !== undefined && typeof title !== 'string') throw Error('title 应为文字')
    ids.add(id.toLowerCase())
    if (typeof project?.source !== 'string' || !project.source) throw Error(id + ' 缺少工程源')
    if (!Array.isArray(project.actions) || project.actions.some((a) => !a)) throw Error(id + ' 需要动作列表')
    if (project.details !== undefined || project.actions?.some((a) => a.reviews !== undefined))
      throw Error('新画法不接受旧像素的 details 或 reviews')
  }
  const base = path === '-' ? process.cwd() : dirname(resolve(path))
  const out = resolve(destination)
  if (existsSync(out)) throw Error('输出目录已存在，请指定新目录')
  mkdirSync(dirname(out), { recursive: true })
  const stage = mkdtempSync(join(dirname(out), '.redraw-'))
  try {
    const report = { palette, ramps, layers, compare, actors: [] }
    const gallery = []
    for (const { id, title = id, project } of actors) {
      const {
        options: { file },
      } = await resolveInput({ source: project.source }, base)
      if (!file) throw Error('整段重画需要 GLB 或库内模型')
      const plan = await planProject(project, file)
      if (!plan.ok) throw Error(id + ' ' + JSON.stringify(plan.errors))
      const { outputs, clips } = await redrawProject(plan, file, {
        palette: task.palette,
        ramps,
        layers,
        compare,
      })
      const packs = {}
      for (const [name, { manifest, png }] of Object.entries(outputs)) {
        const data = Buffer.from(png)
        readGame(manifest, data.readUInt32BE(16), data.readUInt32BE(20))
        packs[name] = { manifest, src: 'data:image/png;base64,' + data.toString('base64') }
        if (name === 'joint' || ['geometry', 'flat', 'light', 'tones'].includes(name)) {
          const folder = name === 'joint' ? join(stage, id, 'game') : join(stage, id, 'layers', name)
          mkdirSync(folder, { recursive: true })
          writeFileSync(join(folder, 'atlas.png'), data)
          writeFileSync(join(folder, 'actions.json'), JSON.stringify(manifest))
        }
      }
      report.actors.push({ id, title, project, framing: plan.framing, clips })
      gallery.push({ id, title, packs })
    }
    writeFileSync(join(stage, 'stats.json'), JSON.stringify(report, null, 2))
    const page = readFileSync(new URL('./redraw.html', import.meta.url), 'utf8')
    const json = JSON.stringify({ palette, gallery }).replaceAll('<', '\\u003c')
    writeFileSync(
      join(stage, 'review.html'),
      page.replace('__REDRAW__', () => json),
    )
    renameSync(stage, out)
    return {
      ok: true,
      review: join(out, 'review.html'),
      stats: join(out, 'stats.json'),
      games: actors.map((a) => join(out, a.id, 'game')),
    }
  } catch (error) {
    rmSync(stage, { recursive: true, force: true })
    throw error
  }
}
