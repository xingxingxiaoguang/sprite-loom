import { sizes, bufferLimit } from '../settings.js'
import { playbackTimeline } from '../timing.js'

// The game package is self-contained. No clip lookup, implicit row order,
// external URLs or camera adjustment when selecting another view.
export function readGame(manifest, width, height) {
  const { image, size, directions, actions, pivot, pixelsPerUnit } = manifest
  function require(value) {
    if (!value) throw Error('动作清单与图集不匹配')
  }
  const vector = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite)
  function records(list) {
    require(Array.isArray(list) && list.length)
    const ids = new Set()
    for (const r of list) {
      require(typeof r?.id === 'string' && r.id.length && !ids.has(r.id))
      ids.add(r.id)
    }
  }
  require(image === 'atlas.png' && sizes.includes(size))
  require(
    Number.isFinite(pixelsPerUnit) && pixelsPerUnit > 0 && vector(pivot?.point, 3) && vector(pivot.canvas, 2),
  )
  require([width, height].every((v) => Number.isSafeInteger(v) && v > 0) && width * height * 4 <= bufferLimit)
  records(directions)
  records(actions)
  for (const d of directions)
    require(vector(d.origin, 2) && Number.isFinite(d.yaw) && Number.isFinite(d.pitch))
  const clocks = actions.map((action) => {
    require(Array.isArray(action.frames) && action.frames.length > 0)
    let time = -1
    for (const frame of action.frames) {
      require(Number.isFinite(frame.sourceSeconds) && frame.sourceSeconds >= 0 && frame.sourceSeconds > time)
      time = frame.sourceSeconds
      require(Array.isArray(frame.cells) && frame.cells.length === directions.length)
      for (const { rect, offset } of frame.cells) {
        require(
          vector(rect, 4) &&
            vector(offset, 2) &&
            [...rect, ...offset].every((q) => Number.isInteger(q) && q >= 0),
        )
        const [x, y, w, h] = rect
        require(
          w > 0 &&
            h > 0 &&
            x + w <= width &&
            y + h <= height &&
            offset[0] + w <= size &&
            offset[1] + h <= size,
        )
      }
    }
    return playbackTimeline(action)
  })
  return { manifest, clocks }
}
