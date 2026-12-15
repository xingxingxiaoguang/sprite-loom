// Consumer in an empty directory. No pipeline, GLB, catalog, or shared clock.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'fast-png'

export function readActionSet(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'actions.json')))
  if (manifest.image !== 'atlas.png') throw Error('Unexpected atlas')
  const { data, width, height, channels } = decode(readFileSync(join(directory, manifest.image)))
  if (channels !== 4) throw Error('Expected RGBA')
  const action = (id) => manifest.actions.find((a) => a.id === id)
  function at(id, us) {
    const a = action(id)
    let clock = a.loop ? us % a.durationUs : Math.min(us, a.durationUs - 1)
    for (const frame of a.frames) {
      if (clock < frame.durationUs) return frame
      clock -= frame.durationUs
    }
    throw Error('Gap in timeline')
  }
  function pixels({ rect: [x, y, w, h] }) {
    if (
      ![x, y, w, h].every(Number.isInteger) ||
      w <= 0 ||
      h <= 0 ||
      x < 0 ||
      y < 0 ||
      x + w > width ||
      y + h > height
    )
      throw Error('Invalid rectangle')
    const output = Buffer.alloc(w * h * 4)
    for (let j = 0; j < h; j++) {
      const start = 4 * ((y + j) * width + x)
      output.set(data.subarray(start, start + 4 * w), 4 * w * j)
    }
    return output
  }
  return { manifest, action, at, pixels }
}
