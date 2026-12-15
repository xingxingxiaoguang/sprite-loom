import { frameDuration } from '../timing.js'
import { frameSheet } from './images.js'

// Copy a clip into the final atlas immediately, so the next bake doesn't
// need to retain this clip's geometry, diagnostics or review alternatives.
export function actionSet(plan) {
  const { size, views, layout, pixelsPerUnit, pivot } = plan
  const directions = views.map(({ id, framing: { yaw, pitch }, origin }) => ({ id, yaw, pitch, origin }))
  const count = plan.actions.reduce((n, a) => n + a.frames, 0) * views.length
  const sheet = frameSheet(size, count, {
    columns: layout === 'rows' ? plan.actions[0].frames : undefined,
    trim: layout === 'trim',
  })
  const actions = plan.actions.map(({ id, loop, durationUs, plan: clock }) => ({
    id,
    loop,
    durationUs,
    frames: clock.sourceSeconds.map((sourceSeconds, i) => ({
      sourceSeconds,
      durationUs: frameDuration(clock, i),
      cells: [],
    })),
  }))
  let next = 0
  function append(clip, view, action) {
    const i = next % actions.length
    if (view !== views[Math.floor(next / actions.length)] || action !== plan.actions[i])
      throw Error('动作或方向顺序不匹配')
    const { id, name, loop, frames, duration, durationUs, plan: expected } = action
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
    clip.stable.frames.forEach((frame, iFrame) => {
      if (frame.clipped) throw Error(id + ' 第 ' + (iFrame + 1) + ' 帧触边，请扩大取景')
      if (!frame.pixels.some((pixel) => pixel >>> 24)) throw Error(id + ' 第 ' + (iFrame + 1) + ' 帧为空')
      actions[i].frames[iFrame].cells.push(sheet.add(frame))
    })
    next++
  }
  function finish() {
    const manifest = { image: 'atlas.png', size, directions, pixelsPerUnit, pivot, actions }
    return { manifest, png: sheet.encodeSheet() }
  }
  return { append, finish }
}
