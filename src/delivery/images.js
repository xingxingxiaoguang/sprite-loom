import { encode } from 'fast-png'
import { strToU8, zipSync } from 'fflate'
import { sheetLayout } from '../settings.js'

export const pad = (n) => String(n).padStart(2, '0')
const png = (pixels, width, height) =>
  encode({
    data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    width,
    height,
    channels: 4,
  })

export function framePng(frame, size) {
  return png(frame.pixels, size, size)
}

function bounds(pixels, n) {
  let left = n,
    top = n,
    right = -1,
    bottom = -1
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!(pixels[y * n + x] >>> 24)) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  if (right < 0) throw Error('无法裁切空帧')
  return [left, top, right - left + 1, bottom - top + 1]
}

// Keep the same number of cells per shelf even when cropped. Thus the
// full-grid estimate remains an upper bound for the working buffer.
export function frameSheet(n, count, { columns = sheetLayout(count).columns, trim = false } = {}) {
  const stride = n * columns
  const sheet = new Uint32Array(stride * n * Math.ceil(count / columns))
  let index = 0,
    x = 0,
    y = 0,
    width = 0,
    height = 0
  function add({ pixels }) {
    if (index >= count || pixels.length !== n * n) throw Error('图集帧数或尺寸不符')
    if (index % columns === 0) {
      x = 0
      y = height
    }
    const [left, top, w, h] = trim ? bounds(pixels, n) : [0, 0, n, n]
    for (let j = 0; j < h; j++) {
      const start = (top + j) * n + left
      sheet.set(pixels.subarray(start, start + w), (y + j) * stride + x)
    }
    const rect = [x, y, w, h]
    x += w
    width = Math.max(width, x)
    height = Math.max(height, y + h)
    index++
    return { rect, offset: [left, top] }
  }
  function encodeSheet() {
    if (index !== count) throw Error('图集缺帧')
    if (width !== stride)
      for (let j = 1; j < height; j++) sheet.copyWithin(j * width, j * stride, j * stride + width)
    return png(sheet.subarray(0, width * height), width, height)
  }
  return { add, encodeSheet }
}

export function sheetPng({ n, T, stable }) {
  const sheet = frameSheet(n, T)
  stable.frames.forEach(sheet.add)
  return sheet.encodeSheet()
}

export function sequenceZip(clip, settings) {
  const files = { 'settings.json': strToU8(JSON.stringify(settings, null, 2)) }
  if (clip.review) files['review.json'] = strToU8(JSON.stringify(clip.review, null, 2))
  clip.stable.frames.forEach((frame, i) => {
    files['frame-' + pad(i + 1) + '.png'] = framePng(frame, clip.n)
  })
  return zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) })
}

// A file-based reader can compare the two rows without a browser. Every
// numbered cell is drawn in its original frame, with integer magnification.
export const comparisonColumns = (count) => Math.min(count, 7)
export function comparisonPng(top, bottom, frames, n, highlight = []) {
  const columns = comparisonColumns(frames.length)
  const scale = Math.max(1, Math.floor(144 / n))
  const side = n * scale,
    gap = 6,
    pitch = side + gap,
    band = 2 * pitch + 20
  const width = columns * pitch + gap,
    height = Math.ceil(frames.length / columns) * band + gap
  const out = new Uint32Array(width * height).fill(0xff191511)
  const digits = [0x7b6f, 0x2492, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249, 0x7bef, 0x7bcf]
  frames.forEach((frame, i) => {
    const left = gap + (i % columns) * pitch
    const y0 = gap + Math.floor(i / columns) * band
    const color = highlight.includes(frame) ? 0xff73bcff : 0xffcbbdaf
    for (const [j, d] of [...pad(frame)].entries()) {
      const x0 = left + Math.floor(side / 2) - 7 + j * 8
      for (let k = 0; k < 15; k++)
        if (digits[d] & (1 << (14 - k))) {
          const pos = (y0 + 2 * Math.floor(k / 3)) * width + x0 + (k % 3) * 2
          out[pos] = out[pos + 1] = out[pos + width] = out[pos + width + 1] = color
        }
    }
    for (const [row, stream] of [top, bottom].entries()) {
      const { pixels } = stream.frames[frame - 1]
      const start = (y0 + 16 + row * pitch) * width + left
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const pixel = pixels[Math.floor(y / scale) * n + Math.floor(x / scale)]
          out[start + y * width + x] = pixel || 0xff312921
        }
      out.fill(row ? 0xffb8de6b : 0xff82705d, start - width, start - width + side)
    }
  })
  return png(out, width, height)
}
