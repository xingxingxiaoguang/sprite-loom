import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { framePng } from '../../src/delivery/images.js'
import { detailReport } from '../../src/pipeline/render/details.js'
import { produce } from '../../src/produce.js'
import { planProject } from '../../src/inputs/project.js'
import { impact, revise } from '../../src/inputs/revision.js'
import { reviewEvidence } from '../../src/delivery/review.js'
import { resolveInput } from './sources.js'

const read = (path) => JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function runProject(path, destination) {
  const base = path === '-' ? process.cwd() : dirname(resolve(path))
  const project = read(path)
  if (typeof project?.source !== 'string' || !project.source) throw Error('source 需要自包含的 GLB 文件路径')
  if (!project.source.startsWith('library:')) project.source = resolve(base, project.source)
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

function recordReview(clip, id, direction, report, stage) {
  if (!clip.review) return
  const { schema, scope, signature } = clip.review
  const { events, pages } = reviewEvidence(clip)
  const folder = 'author/' + id + '/' + direction + '/'
  mkdirSync(join(stage, folder), { recursive: true })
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
    file = (await resolveInput({ source: project.source }, process.cwd())).options.file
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
    pendingReviews: project.actions.flatMap(
      (a) => a.reviews?.map((r) => ({ id: a.id, direction: r.direction })) ?? [],
    ),
  }
  if (destination === undefined) return report
  const out = resolve(destination)
  if (existsSync(out)) throw Error('输出目录已存在，请指定新目录')
  mkdirSync(dirname(out), { recursive: true })
  const stage = mkdtempSync(join(dirname(out), '.spriteloom-'))
  try {
    mkdirSync(join(stage, 'author'))
    Object.assign(report, { warnings: [], queue: [], reviews: [] })
    const { manifest, png } = await produce(project, plan, file, (result, { id }, { id: direction }) => {
      report.recomputed.push({ id, direction })
      if (project.details) {
        report.details ??= []
        const encode = ({ pixels, marked, w }, i) => {
          const folder = 'author/' + id + '/' + direction
          mkdirSync(join(stage, folder), { recursive: true })
          const file = folder + '/detail-' + (i + 1) + '.png'
          writeFileSync(join(stage, file), framePng({ pixels }, w))
          return { file, marked, size: w }
        }
        report.details.push({ id, direction, ...detailReport(result.stable.frames, encode) })
      }
      if (['unsupported', 'insufficient', 'unfitted'].includes(result.recovery.reason))
        report.warnings.push({ id, direction, reason: result.recovery.reason })
      recordReview(result, id, direction, report, stage)
    })
    mkdirSync(join(stage, 'game'))
    writeFileSync(join(stage, 'game', manifest.image), png)
    write(join(stage, 'game', 'actions.json'), manifest)
    if (project.details) {
      const page = readFileSync(new URL('./details.html', import.meta.url), 'utf8')
      const header = new DataView(png.buffer, png.byteOffset, png.byteLength)
      const data = {
        manifest,
        atlas: [header.getUint32(16), header.getUint32(20)],
        clips: report.details,
        sourceHash: plan.framing.sourceHash,
        pins: project.details.pins,
      }
      report.detailView = 'author/details.html'
      const json = JSON.stringify(data).replaceAll('<', '\\u003c')
      writeFileSync(
        join(stage, report.detailView),
        page.replace('__DATA__', () => json),
      )
    }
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
  } catch (error) {
    const { id, direction, message } = error
    return {
      ...failed,
      recomputed: report.recomputed,
      error: message,
      errors: [{ id, direction, error: message }],
    }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
