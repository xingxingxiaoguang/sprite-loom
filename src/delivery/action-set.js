import { frameDuration } from '../timing.js'
import { frameSheet } from './images.js'

// Copy a clip into the final atlas immediately, so the next bake doesn't
// need to retain this clip's geometry, diagnostics or review alternatives.
export function actionSet(plan) {
  const { size, direction, origin, pixelsPerUnit, pivot } = plan
  const sheet = frameSheet(
    size,
    plan.actions.reduce((n, a) => n + a.frames, 0),
  )
  const actions = []
  function append(clip) {
    const { id, name, loop, frames, duration, durationUs, plan: expected } = plan.actions[actions.length]
    if (
      clip.n !== size ||
      clip.stable.frames.length !== frames ||
      clip.duration !== duration ||
      (name && clip.clip !== name)
    )
      throw Error(id + ' 成品与预检不匹配')
    const planClock = clip.timeline
    if (
      !planClock ||
      planClock.durationUs !== durationUs ||
      planClock.loop !== loop ||
      planClock.endsUs.length !== frames ||
      planClock.sourceSeconds.length !== frames ||
      expected.endsUs.some(
        (end, i) => end !== planClock.endsUs[i] || expected.sourceSeconds[i] !== planClock.sourceSeconds[i],
      )
    )
      throw Error(id + ' 成品与预检时间不匹配')
    const cells = clip.stable.frames.map((frame, i) => {
      if (frame.clipped) throw Error(id + ' 第 ' + (i + 1) + ' 帧触边，请扩大取景')
      if (!frame.pixels.some((pixel) => pixel >>> 24)) throw Error(id + ' 第 ' + (i + 1) + ' 帧为空')
      return {
        rect: sheet.add(frame),
        sourceSeconds: planClock.sourceSeconds[i],
        durationUs: frameDuration(planClock, i),
      }
    })
    actions.push({ id, loop, durationUs, frames: cells })
  }
  function finish() {
    const manifest = { image: 'atlas.png', direction, origin, pixelsPerUnit, pivot, actions }
    return { manifest, png: sheet.encodeSheet() }
  }
  return { append, finish }
}
