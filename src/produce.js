import { bake } from './bake.js'
import { actionSet } from './delivery/action-set.js'

// The caller owns I/O and diagnostics. Only one action and view are retained
// while the atlas is built. All views use the same compiled action clock.
export async function produce(project, plan, file, onClip = () => {}) {
  const bundle = actionSet(plan)
  for (const view of plan.views)
    for (const [i, action] of plan.actions.entries()) {
      const { id, clipIndex, frames, plan: timeline } = action
      const review = project.actions[i].reviews?.find((r) => r.direction === view.id)
      try {
        const result = await bake({
          model: 'glb',
          action: 'motion',
          file,
          clipIndex,
          frames,
          timeline,
          size: plan.size,
          outline: plan.outline,
          details: project.details,
          framing: view.framing,
          review,
        })
        bundle.append(result, view, action)
        onClip(result, action, view)
      } catch (error) {
        const hint = review ? '请核对该方向的复核决定并重新判断。' : ''
        throw Object.assign(new Error(view.id + ' ' + id + ' ' + error.message + hint), {
          id,
          direction: view.id,
        })
      }
    }
  return bundle.finish()
}
