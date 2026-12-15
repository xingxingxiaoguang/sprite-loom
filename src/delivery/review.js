import { neighbor } from '../timing.js'
import { strToU8, zipSync } from 'fflate'
import { previewChoice, selected } from '../pipeline/review.js'
import { pad, comparisonPng } from './images.js'

// The same ranges and decisions feed the browser's labeled sheets and
// the CLI's machine-readable review queue. Other choices stay fixed.
export function* reviewPages(clip) {
  const { review, T } = clip
  if (!review) return
  const loop = review.source.loop === true && T > 1
  const whole = review.scope === 'clip'
  for (const [index, event] of review.events.entries()) {
    const base = previewChoice(clip, index, 'base')
    const candidate = previewChoice(clip, index, 'candidate')
    const range = whole ? Array.from({ length: T }, (_, i) => i + 1) : event.frames
    for (let start = 0; start < range.length; start += 5) {
      const core = range.slice(start, start + 5)
      const frames = [...core]
      const previous = neighbor(core[0] - 1, -1, T, loop)
      const next = neighbor(core.at(-1) - 1, 1, T, loop)
      if (previous !== null) frames.unshift(previous + 1)
      if (next !== null) frames.push(next + 1)
      const page = start / 5 + 1
      const name = 'event-' + pad(index + 1) + '-' + pad(page) + '.png'
      yield { index, event, page, name, frames, base, candidate }
    }
  }
}
export function reviewEvidence(clip) {
  const { review, n } = clip
  const files = {}
  const events =
    review?.events.map((e, i) => ({
      event: i + 1,
      frames: e.frames,
      status: e.status,
      choice: e.choice,
      effective: selected(e) ? 'candidate' : 'base',
      pages: [],
    })) ?? []
  for (const { index, event, frames, name, base, candidate } of reviewPages(clip)) {
    files[name] = comparisonPng(base, candidate, frames, n, event.frames)
    events[index].pages.push({ file: name, frames })
  }
  return { events, pages: files }
}

const guide = `SpriteLoom · 形变复核
每页从左向右，含前后相邻帧。上排保留原样，下排采用候选，橙色为检出的形变帧。
请检查轮廓、表情、遮挡、细小部件和进出动作的节奏，保留真实形变。
review.json 使用从 1 开始的帧号。只改 events 中的 choice 字段。
auto 沿用自动判断，candidate 采用候选，base 保留原样。状态为 unavailable 时不能强制采用。
scope 为 segment 时，每个片段单独决定，对照时其余片段保持当前选择。
scope 为 clip 时，查看全部图页。只有 source.loop 为 true 时才检查首尾接缝。只改 events[0].choice，决定作用于整段，runs 用于定位。
在工作台「载入决定」中打开修改后的 review.json。仅适用于匹配的输入与设置。
`

export function reviewBundle(clip) {
  const files = { 'review.json': strToU8(JSON.stringify(clip.review, null, 2)), 'README.txt': strToU8(guide) }
  Object.assign(files, reviewEvidence(clip).pages)
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
}
