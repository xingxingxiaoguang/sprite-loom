import { previewChoice } from './review.js'
import { strToU8, zipSync } from 'fflate'

const pad = (n) => String(n).padStart(2, '0')
const guide = `PixelBake · 形变复核
每页从左向右，含前后相邻帧。上排保留原样，下排采用候选，橙色为检出的形变帧。
请检查轮廓、表情、遮挡、细小部件和进出动作的节奏，保留真实形变。
review.json 使用从 1 开始的帧号。只改 events 中的 choice 字段。
auto 沿用自动判断，candidate 采用候选，base 保留原样。状态为 unavailable 时不能强制采用。
scope 为 segment 时，每个片段单独决定，对照时其余片段保持当前选择。
scope 为 loop 时，查看全部图页和接缝。只改 events[0].choice，决定作用于整段，runs 用于定位。
在工作台「载入决定」中打开修改后的 review.json。仅适用于匹配的输入与设置。
`
// Include a clean neighbor on both sides of each run. Show the actual
// exported images at integer zoom, independent of any preview toggles.
export async function reviewBundle(clip) {
  // Snapshot decisions before the first asynchronous sheet encoding.
  clip = { ...clip }
  const { review, n, T } = clip
  const whole = review.scope === 'loop'
  const files = {
    'review.json': strToU8(JSON.stringify(review, null, 2)),
    'README.txt': strToU8(guide),
  }
  const src = document.createElement('canvas')
  src.width = src.height = n
  const size = n * Math.floor(192 / n)
  for (const [index, event] of review.events.entries()) {
    const base = previewChoice(clip, index, 'base')
    const candidate = previewChoice(clip, index, 'candidate')
    const range = whole ? Array.from({ length: T }, (_, i) => i + 1) : event.frames
    for (let start = 0; start < range.length; start += 5) {
      const core = range.slice(start, start + 5)
      const frames = [((core[0] + T - 2) % T) + 1, ...core, (core.at(-1) % T) + 1]
      const sheet = document.createElement('canvas')
      sheet.width = 98 + frames.length * (size + 6)
      sheet.height = 2 * size + 100
      const ctx = sheet.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.fillStyle = '#10141a'
      ctx.fillRect(0, 0, sheet.width, sheet.height)
      function text(label, x, y, color = '#e6edf4') {
        ctx.fillStyle = color
        ctx.font = '600 15px "Helvetica Neue", "PingFang SC", sans-serif'
        ctx.fillText(label, x, y)
      }
      text(
        'PixelBake   /   ' +
          (whole ? '整段 · 页 ' + pad(start / 5 + 1) : '片段 ' + pad(index + 1)) +
          '    ·    ' +
          n +
          ' × ' +
          n +
          ' px',
        18,
        29,
        '#78e5c3',
      )
      text(
        '原始位置   /   ' +
          (event.status === 'auto' ? '自动补偿' : event.status === 'review' ? '待复核' : '保留原样'),
        sheet.width - 184,
        29,
      )
      text('保留', 22, 76 + size / 2)
      text('候选', 22, 84 + 1.5 * size, '#78e5c3')
      frames.forEach((frame, i) => {
        const x = 84 + i * (size + 6)
        text(
          '第 ' + pad(frame) + ' 帧',
          x + size / 2 - 28,
          57,
          event.frames.includes(frame) ? '#ffbe7e' : '#96a6b7',
        )
        ;[base, candidate].forEach((stream, row) => {
          const y = 72 + row * (size + 8)
          ctx.fillStyle = '#232931'
          ctx.fillRect(x, y, size, size)
          const { pixels } = stream.frames[frame - 1]
          src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), n, n), 0, 0)
          ctx.drawImage(src, x, y, size, size)
        })
      })
      const png = await new Promise((resolve) => sheet.toBlob(resolve, 'image/png'))
      files['event-' + pad(index + 1) + '-' + pad(start / 5 + 1) + '.png'] = new Uint8Array(
        await png.arrayBuffer(),
      )
    }
  }
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
}
