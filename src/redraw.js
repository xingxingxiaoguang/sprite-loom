import { makeScene } from './bake.js'
import { captureGeometry } from './inputs/cache.js'
import { actionSet } from './delivery/action-set.js'
import { bakeCache } from './pipeline/bake-cache.js'
import { redraw, contour } from './pipeline/redraw/paint.js'

// Project clocks and framing are shared with delivery. An optional reference
// render is run after synthesis and is never an input to the new renderer.
export async function redrawProject(
  plan,
  file,
  { palette, ramps, layers, compare = false } = {},
  inspect = () => {},
) {
  const keys =
    layers !== undefined
      ? [...(compare ? ['base', 'prior'] : []), 'geometry', 'flat', 'light', 'tones', 'joint']
      : compare
        ? ['base', 'local', 'spatial', 'joint']
        : ['joint']
  const sheets = Object.fromEntries(keys.map((k) => [k, actionSet(plan)]))
  const clips = []
  const n = plan.size
  for (const view of plan.views)
    for (const action of plan.actions) {
      const { clipIndex, frames, plan: timeline } = action
      const options = {
        model: 'glb',
        action: 'motion',
        file,
        clipIndex,
        frames,
        timeline,
        loop: timeline.loop,
        size: n,
        framing: view.framing,
      }
      const world = await makeScene(options)
      const cache = captureGeometry(world, frames)
      const { versions, stats, measure } = redraw(cache, world.camera, {
        ...options,
        outline: plan.outline,
        palette,
        ramps,
        layers,
        compare,
      })
      if (compare) {
        const ref = await bakeCache(cache, world.camera, { ...options, outline: false })
        versions.base = ref.stable.frames.map(({ pixels: fill }) => ({
          fill,
          pixels: contour(fill, n, plan.outline && 0xff251827),
        }))
      }
      const metrics = {}
      for (const key of keys) {
        const rendered = versions[key]
        metrics[key] = measure(rendered)
        for (const frame of rendered) {
          const p = frame.pixels
          for (let j = 0; j < n; j++)
            if (p[j] || p[n * n - 1 - j] || p[n * j] || p[n * j + n - 1]) {
              frame.clipped = true
              break
            }
        }
        sheets[key].append(
          { n, stable: { frames: rendered }, clip: world.clip, duration: world.duration, timeline },
          view,
          action,
        )
      }
      inspect({ view, action, versions })
      clips.push({ direction: view.id, action: action.id, ...stats, metrics })
    }
  return { clips, outputs: Object.fromEntries(keys.map((k) => [k, sheets[k].finish()])) }
}
