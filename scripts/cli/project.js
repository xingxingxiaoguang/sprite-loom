import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { bake } from '../../src/bake.js'
import { planProject } from '../../src/inputs/project.js'
import { actionSet } from '../../src/delivery/action-set.js'
import { glbBytes } from './sources.js'

export async function runProject(path, destination) {
  const base = path === '-' ? process.cwd() : dirname(resolve(path))
  const project = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
  if (typeof project?.source !== 'string' || !project.source) throw Error('source 需要自包含的 GLB 文件路径')
  const file = glbBytes(resolve(base, project.source))
  const plan = await planProject(project, file)
  if (!plan.ok || destination === undefined) return plan
  const out = resolve(destination)
  if (existsSync(out)) throw Error('输出目录已存在，请指定新目录')
  const bundle = actionSet(plan),
    warnings = [],
    queue = []
  for (const { id, clipIndex, frames, plan: clock } of plan.actions) {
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
    })
    bundle.append(result)
    if (['unsupported', 'insufficient', 'unfitted'].includes(result.recovery.reason))
      warnings.push({ id, reason: result.recovery.reason })
    for (const [index, event] of (result.review?.events ?? []).entries()) {
      if (event.status === 'review') queue.push({ id, event: index + 1, frames: event.frames })
    }
  }
  const { manifest, png } = bundle.finish()
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out)
  writeFileSync(join(out, manifest.image), png)
  const target = join(out, 'actions.json')
  writeFileSync(target, JSON.stringify(manifest, null, 2) + '\n')
  return { ...plan, warnings, queue, manifest: target }
}
