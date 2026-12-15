const innerDefaults = {
  innerStrength: 0,
  innerDepth: 100,
  innerCrease: 20,
  innerAdaptive: true,
  innerColor: 'auto',
}
export const defaults = Object.freeze({ outline: false, protect: true, edgeStrength: 0, ...innerDefaults })

// A single projection of the style for baking, replay, review and delivery.
export function innerStyle(options) {
  const style = { ...innerDefaults }
  for (const key of Object.keys(style)) if (options[key] !== undefined) style[key] = options[key]
  for (const key of ['innerStrength', 'innerDepth', 'innerCrease']) {
    if (!Number.isFinite(style[key]) || style[key] < 0 || style[key] > 100)
      throw Error(key + ' 应为 0 到 100 之间的数字')
  }
  if (typeof style.innerAdaptive !== 'boolean') throw Error('innerAdaptive 应为 true 或 false')
  if (
    style.innerColor !== 'auto' &&
    (typeof style.innerColor !== 'string' || !/^#[\da-f]{6}$/i.test(style.innerColor))
  )
    throw Error('innerColor 应为 auto 或 #RRGGBB')
  style.innerColor = style.innerColor.toLowerCase()
  return style
}
export const format = Object.freeze({ size: 64, frames: 24 })
export const sizes = [32, 48, 64, 96, 128]
export const frameCounts = [12, 24, 36, 48, 60]

export function sheetLayout(count) {
  const columns = Math.ceil(Math.sqrt(count))
  return { columns, rows: Math.ceil(count / columns) }
}

export const bufferLimit = 192 * 1024 * 1024
export function checkSheet(size, frames) {
  if (!sizes.includes(size)) throw Error('size 可选 ' + sizes)
  if (!Number.isSafeInteger(frames) || frames <= 0) throw Error('frames 应为正整数')
  const { columns, rows } = sheetLayout(frames)
  if (columns * rows * size * size * 4 > bufferLimit) throw Error('图集像素超过 192 MiB，请减少帧数或尺寸')
}
