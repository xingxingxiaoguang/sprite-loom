import { timeline } from './timing.js'
import { captureGeometry } from './inputs/cache.js'
import { fromGLB } from './inputs/glb.js'
import { createWorld } from './inputs/world.js'
import { demoScene } from './samples/scenes.js'
import { withPulse, demoActions } from './samples/pulse.js'
import { bakeCache } from './pipeline/bake-cache.js'
import { format } from './settings.js'

// Only this entry point chooses a source. The solver receives sampled geometry.
export async function makeScene(options) {
  const { model, action, file, frames = format.frames, size = format.size, clipIndex = 0, framing } = options
  if (model === 'glb')
    return createWorld(await fromGLB(file, action, clipIndex, framing, { ...options, frames, size }), action)
  const pulse = model === 'sprout' && demoActions.includes(action)
  const input = demoScene(model, action, frames)
  const world = createWorld(input, pulse || action === 'squash' ? 'motion' : action)
  return pulse ? withPulse(world, action, frames, size) : world
}

export async function bake(options, progress = () => {}) {
  options = { ...format, ...options }
  const world = await makeScene(options)
  if (!world.timeline && (options.sourceSeconds !== undefined || options.includeEnd !== undefined))
    throw Error('自定源时刻仅适用于 GLB 内置动画')
  const plan =
    world.timeline ??
    timeline(options.frames / 12, {
      frames: options.frames,
      loop: options.loop ?? true,
      durationsUs: options.durationsUs,
    })
  const cache = captureGeometry(world, options.frames, (v) => progress(v * 0.12))
  const result = await bakeCache(
    cache,
    world.camera,
    { ...options, timeline: plan, loop: plan.loop },
    world.diagnostic,
    progress,
  )
  const { clip, clips, duration, auto } = world
  return { ...result, clip, clips, duration, auto, timeline: plan }
}
