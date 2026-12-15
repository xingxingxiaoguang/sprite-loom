import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { bake } from '../../src/bake.js'
import { planProject } from '../../src/inputs/project.js'
import { impact, revise } from '../../src/inputs/revision.js'
import { actionSet } from '../../src/delivery/action-set.js'
import { reviewEvidence } from '../../src/delivery/review.js'
import { glbBytes } from './sources.js'

const read = (path) => JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function runProject(path, destination) {
  const base = path === '-' ? process.cwd() : dirname(resolve(path))
  const project = read(path)
  if (typeof project?.source !== 'string' || !project.source) throw Error('source 需要自包含的 GLB 文件路径')
  project.source = resolve(base, project.source)
  return build(project, destination, { undo: [], redo: [] })
}

export async function reviseProject(directory, path, destination) {
  const author = resolve(directory, 'author')
  const project = read(join(author, 'project.json'))
  const previous = read(join(author, 'report.json'))
  const { checksum, ...history } = read(join(author, 'history.json'))
  if (hash([project, previous, history]) !== checksum)
    throw Error('工程、报告或历史已手动修改，请用 project 重新生成后再改稿')
  const next = revise(previous, project, history, read(path))
  return build(next.project, destination, history, previous, next.edit)
}

function recordReview(clip, id, report, stage) {
  if (!clip.review) return
  const direction = report.direction.id
  const { schema, scope, signature } = clip.review
  const { events, pages } = reviewEvidence(clip)
  const folder = 'author/' + id + '/'
  mkdirSync(join(stage, folder))
  write(join(stage, folder, 'review.json'), clip.review)
  for (const [name, data] of Object.entries(pages)) writeFileSync(join(stage, folder, name), data)
  for (const [i, e] of events.entries()) {
    e.runs = clip.review.events[i].runs
    for (const p of e.pages) p.file = folder + p.file
    if (e.status === 'review' && e.choice === 'auto')
      report.queue.push({
        id,
        direction,
        event: e.event,
        frames: e.frames,
        pages: e.pages.map((p) => p.file),
      })
  }
  report.reviews.push({
    id,
    direction,
    schema,
    scope,
    signature,
    file: folder + 'review.json',
    rows: ['base', 'candidate'],
    events,
  })
}

async function build(project, destination, history, previous, edit) {
  const ids = Array.isArray(project.actions) ? project.actions.map((a) => a?.id) : []
  const failed = { ok: false, incomplete: ids, recomputed: [] }
  let file, plan
  try {
    file = glbBytes(project.source)
    plan = await planProject(project, file)
    if (!plan.ok) return { ...plan, ...failed }
    if (previous && previous.framing.sourceHash !== plan.framing.sourceHash)
      throw Error('源文件已变更，旧工程选择失效，请重新创建工程')
  } catch (error) {
    return { ...failed, error: error.message }
  }
  const report = {
    ...plan,
    affected: impact(plan, previous, edit),
    recomputed: [],
    pendingReviews: project.actions.filter((a) => a.review).map((a) => a.id),
  }
  if (destination === undefined) return report
  const out = resolve(destination)
  if (existsSync(out)) throw Error('输出目录已存在，请指定新目录')
  mkdirSync(dirname(out), { recursive: true })
  const stage = mkdtempSync(join(dirname(out), '.spriteloom-'))
  try {
    mkdirSync(join(stage, 'author'))
    Object.assign(report, { warnings: [], queue: [], reviews: [] })
    const bundle = actionSet(plan)
    for (const [i, { id, clipIndex, frames, plan: clock }] of plan.actions.entries()) {
      const { review } = project.actions[i]
      try {
        const result = await bake({
          model: 'glb',
          action: 'motion',
          file,
          clipIndex,
          frames,
          timeline: clock,
          size: plan.size,
          outline: plan.outline,
          framing: plan.framing,
          review,
        })
        report.recomputed.push(id)
        bundle.append(result)
        if (['unsupported', 'insufficient', 'unfitted'].includes(result.recovery.reason))
          report.warnings.push({ id, reason: result.recovery.reason })
        recordReview(result, id, report, stage)
      } catch (error) {
        const detail = review ? '复核未能应用，请清除该动作 review 后重新判断。' : ''
        return {
          ...failed,
          recomputed: report.recomputed,
          error: id + ' ' + detail + error.message,
          errors: [{ id, error: error.message }],
        }
      }
    }
    const { manifest, png } = bundle.finish()
    mkdirSync(join(stage, 'game'))
    writeFileSync(join(stage, 'game', manifest.image), png)
    write(join(stage, 'game', 'actions.json'), manifest)
    report.pendingReviews = []
    write(join(stage, 'author', 'project.json'), project)
    write(join(stage, 'author', 'report.json'), report)
    write(join(stage, 'author', 'history.json'), { ...history, checksum: hash([project, report, history]) })
    renameSync(stage, out)
    return {
      ...report,
      manifest: join(out, 'game', 'actions.json'),
      project: join(out, 'author', 'project.json'),
    }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
