import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { defaults, format, innerStyle, checkSheet } from '../../src/settings.js'
import { bake } from '../../src/bake.js'
import { packageClip } from '../../src/delivery/package.js'
import { resolveInput } from './sources.js'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
const fields = [
  'source',
  'clip',
  'action',
  'sharedView',
  'loop',
  'includeEnd',
  'sourceSeconds',
  'durationsUs',
  'review',
  ...Object.keys(format),
  ...Object.keys(defaults),
]
function checkFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('任务必须为 JSON 对象')
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error('未知字段 ' + key)
}
function validateBatch(job) {
  checkFields(job, ['defaults', 'clips'])
  if (job.defaults !== undefined)
    checkFields(
      job.defaults,
      fields.filter((f) => f !== 'review'),
    )
  if (!Array.isArray(job.clips) || !job.clips.length) throw Error('clips 需要至少一项')
  const ids = new Set()
  for (const item of job.clips) {
    const id = item?.id
    if (typeof id !== 'string' || !/^[-_\p{L}\p{N}]{1,80}$/u.test(id))
      throw Error('id 只允许 1–80 个字母、汉字、数字、横线或下划线')
    const key = id.normalize().toLowerCase()
    if (ids.has(key)) throw Error('重复 id ' + id)
    ids.add(key)
  }
}

async function render(task, base, out, choices) {
  checkFields(task, ['id', ...fields])
  const { id, size, frames, protect, edgeStrength, outline, review, sharedView } = task
  checkSheet(size, frames)
  if (
    (task.loop !== undefined && typeof task.loop !== 'boolean') ||
    typeof protect !== 'boolean' ||
    typeof outline !== 'boolean' ||
    (sharedView !== undefined && typeof sharedView !== 'boolean')
  )
    throw Error('开关使用 true 或 false')
  if (review !== undefined && (typeof review !== 'string' || !review)) throw Error('review 应指向决定文件')
  const { options, source, entry, asset } = await resolveInput(task, base)
  const { includeEnd, sourceSeconds, durationsUs } = task
  const config = {
    ...options,
    loop: task.loop ?? options.loop,
    includeEnd,
    sourceSeconds,
    durationsUs,
    size,
    frames,
    protect,
    edgeStrength,
    outline,
    ...innerStyle(task),
  }
  if (review) {
    config.review = json(resolve(base, review))
    if (!config.review) throw Error('复核文件为空')
    for (const [index, choice] of choices ?? []) {
      const event = config.review.events?.[index - 1]
      if (!event) throw Error('没有第 ' + index + ' 个复核事件')
      event.choice = choice
    }
  }
  const clip = await bake(config)
  const { files, report } = packageClip(clip, config, asset, entry)
  const dir = join(out, id)
  mkdirSync(dir)
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data)
  write(join(dir, 'settings.json'), report.settings)
  if (clip.review) write(join(dir, 'review.json'), clip.review)
  const replay = { ...task, source, review: clip.review ? id + '/review.json' : undefined }
  return { replay, report: { id, source, ...report } }
}

// A choice references a prior output, never an unverified frame number.
// bake() still validates the source, settings, frame ranges and candidate pixels.
export function decide(run, destination, args) {
  const choices = new Map()
  for (const arg of args) {
    const match = /^([^:]+):([1-9]\d*)=(auto|base|candidate)$/.exec(arg)
    if (!match) throw Error('决定格式为 id:事件号=auto|base|candidate')
    const [, id, index, choice] = match
    if (!choices.has(id)) choices.set(id, new Map())
    const decisions = choices.get(id)
    if (decisions.has(+index)) throw Error('重复决定 ' + id + ':' + index)
    decisions.set(+index, choice)
  }
  return bakeJobs(join(run, 'replay.json'), destination, choices)
}

export async function bakeJobs(file, destination, choices) {
  const base = file === '-' ? process.cwd() : dirname(resolve(file)),
    out = resolve(destination)
  const job = json(file === '-' ? 0 : file)
  validateBatch(job)
  if (choices) {
    for (const id of choices.keys()) {
      if (!job.clips.some((c) => c.id === id && c.review)) throw Error('没有可复核的任务 ' + id)
    }
    job.clips = job.clips.filter((item) => choices.has(item.id))
  }
  if (existsSync(out)) throw Error('输出目录已存在，请指定新目录以保留现有决定')
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out)
  const completed = [],
    queue = [],
    warnings = [],
    errors = [],
    replay = []
  for (const item of job.clips) {
    try {
      const result = await render(
        { ...format, ...defaults, ...job.defaults, ...item },
        base,
        out,
        choices?.get(item.id),
      )
      completed.push(result.report)
      replay.push(result.replay)
      const { metrics, detection } = result.report
      if (result.report.settings.loop === null)
        warnings.push({
          id: item.id,
          reason: 'unknown-loop',
          suggestion: '未提供循环语义，根据段内相邻帧评估。确认循环后设置 loop 为 true。',
        })
      if (metrics.clipped) warnings.push({ id: item.id, reason: 'clipped' })
      if (['unsupported', 'insufficient', 'unfitted'].includes(detection))
        warnings.push({ id: item.id, reason: detection })
      for (const e of result.report.review?.events ?? []) {
        if (e.status === 'review' && e.choice === 'auto')
          queue.push({
            id: item.id,
            event: e.event,
            scope: result.report.review.scope,
            frames: e.frames,
            decision: item.id + '/review.json',
            pages: e.pages.map((p) => item.id + '/' + p.file),
          })
      }
    } catch (err) {
      errors.push({ id: item.id, error: err.message })
    }
  }
  const summary = { ok: !errors.length, completed: completed.length, queue, warnings, errors }
  write(join(out, 'report.json'), { ...summary, clips: completed })
  if (replay.length) write(join(out, 'replay.json'), { clips: replay })
  return {
    ...summary,
    report: join(out, 'report.json'),
    ...(replay.length ? { replay: join(out, 'replay.json') } : {}),
  }
}
