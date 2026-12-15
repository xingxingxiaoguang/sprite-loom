import { sampleTime } from '../timing.js'
import { frameSheet } from './images.js'

// Copy a clip into the final atlas immediately, so the next bake doesn't
// need to retain this clip's geometry, diagnostics or review alternatives.
export function actionSet(plan) {
  const { size, direction, origin, pixelsPerUnit } = plan
  const sheet = frameSheet(
    size,
    plan.actions.reduce((n, a) => n + a.frames, 0),
  )
  const actions = []
  function append(clip) {
    const { id, name, loop, frames, duration, durationUs } = plan.actions[actions.length]
    if (
      clip.n !== size ||
      clip.stable.frames.length !== frames ||
      clip.duration !== duration ||
      (name && clip.clip !== name)
    )
      throw Error(id + ' 成品与预检不匹配')
    // Round absolute boundaries, never accumulate rounded frame lengths.
    const boundary = (i) => Math.round(sampleTime(i, frames, durationUs))
    const cells = clip.stable.frames.map((frame, i) => {
      if (frame.clipped) throw Error(id + ' 第 ' + (i + 1) + ' 帧触边，请扩大取景')
      if (!frame.pixels.some((pixel) => pixel >>> 24)) throw Error(id + ' 第 ' + (i + 1) + ' 帧为空')
      return {
        rect: sheet.add(frame),
        sourceSeconds: sampleTime(i, frames, duration),
        durationUs: boundary(i + 1) - boundary(i),
      }
    })
    actions.push({ id, loop, durationUs, frames: cells })
  }
  function finish() {
    const manifest = { image: 'atlas.png', direction, origin, pixelsPerUnit, actions }
    return { manifest, png: sheet.encodeSheet() }
  }
  return { append, finish }
}
