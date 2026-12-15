import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { format, sizes, frameCounts } from '../../src/settings.js'
import { resolveInput } from './sources.js'

export async function traceJob(file) {
  const base = file === '-' ? process.cwd() : dirname(resolve(file))
  const job = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'))
  const fields = [
    'source',
    'action',
    'clip',
    'sharedView',
    'size',
    'frames',
    'space',
    'anchor',
    'votes',
    'points',
    'loop',
  ]
  if (!job || typeof job !== 'object' || Array.isArray(job)) throw Error('跟踪任务必须为 JSON 对象')
  for (const key of Object.keys(job)) if (!fields.includes(key)) throw Error('未知字段 ' + key)
  const { size, frames, loop, points, space = 'raw', anchor = 'geometry', sharedView } = { ...format, ...job }
  if (!sizes.includes(size) || !frameCounts.includes(frames))
    throw Error('size 可选 ' + sizes + '。frames 可选 ' + frameCounts)
  if (sharedView !== undefined && typeof sharedView !== 'boolean')
    throw Error('sharedView 应为 true 或 false')
  const { options, source } = await resolveInput(job, base)
  const world = await makeScene({ ...options, frames, size })
  const cache = captureGeometry(world, frames)
  const traces = traceSurface(cache, world.camera, { size, loop, points, space, anchor, votes: job.votes })
  const asset = options.file
    ? createHash('sha256').update(new Uint8Array(options.file)).digest('hex')
    : undefined
  return {
    ok: true,
    source,
    asset,
    action: options.action,
    clip: world.clip,
    clipIndex: options.clipIndex,
    framing: options.framing ?? world.auto,
    size,
    frames,
    loop,
    space,
    anchor,
    ...(job.votes && { votes: true }),
    selection: points === 'flashes' ? 'flashes' : 'manual',
    count: traces.length,
    traces,
  }
}
