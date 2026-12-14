import { strToU8, zipSync } from 'fflate'

const pad = (n) => String(n).padStart(2, '0')
const guide = `PixelBake · 离线复核
每个片段按时间从左向右排列，含前一帧和后一帧。上排 B2，下排候选。橙色为需要判断的帧。
比较轮廓、局部表情、遮挡、细小部件和进入退出动作的节奏。大幅真实形变需要保留。
review.json 的 events 按一基帧号列出片段。status 为 auto 时自动使用候选，review 时需要判断，unavailable 时无可靠候选。
只需修改 choice 字段。auto 沿用自动决定，candidate 采用候选，b2 保留旧结果。无可靠候选时无法强制使用。
用工作台的「载入决定」载入修改后的 review.json。选择仅对匹配的输入与设置生效。
`

const loopGuide = `PixelBake · 整段复核
整段动画共用正常帧的拟合。上排 B2.4，下排候选。橙色为检出的形变帧，灰色为其他帧。
按顺序检查全部图页，尤其留意形变之外的抖动。比较眼睛和细线、四肢运动、遮挡和首尾接缝。
review.json 的 events[0].runs 列出各片段，correctedFrames 只包含获得共同位移修正的形变帧。
只修改 events[0].choice。auto 沿用自动结果，candidate 采用整段候选，b24 完整还原旧版。所有帧号从 1 开始。
工作台「载入决定」可立即应用匹配的 review.json。各页只是查看范围，一次选择作用于整个循环。
`
// Include a clean neighbor on both sides of each run. Show the actual
// exported images at integer zoom, independent of any preview toggles.
export async function reviewBundle({ review, b2, candidate, n, T }) {
  const whole = review.scope === 'loop'
  const files = {
    'review.json': strToU8(JSON.stringify(review, null, 2)),
    'README.txt': strToU8(whole ? loopGuide : guide),
  }
  const src = document.createElement('canvas')
  src.width = src.height = n
  const size = n * Math.floor(192 / n)
  for (const [index, event] of review.events.entries()) {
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
          (event.status === 'auto' ? '自动补偿' : event.status === 'review' ? '待复核' : '沿用 B2'),
        sheet.width - 184,
        29,
      )
      text(whole ? 'B2.4' : 'B2', 22, 76 + size / 2)
      text('候选', 22, 84 + 1.5 * size, '#78e5c3')
      frames.forEach((frame, i) => {
        const x = 84 + i * (size + 6)
        text(
          '第 ' + pad(frame) + ' 帧',
          x + size / 2 - 28,
          57,
          event.frames.includes(frame) ? '#ffbe7e' : '#96a6b7',
        )
        ;[b2, candidate].forEach((stream, row) => {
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
