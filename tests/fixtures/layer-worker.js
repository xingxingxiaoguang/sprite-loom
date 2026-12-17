import { gunzipSync, strFromU8 } from 'fflate'
import { formTable, formPass, layerSettings } from '../../src/pipeline/redraw/form.js'
import { contour } from '../../src/pipeline/redraw/paint.js'
let clips
self.onmessage = ({ data: { id, clip, size, outline, layers, ramps, init } }) => {
  try {
    if (init) clips = init
    const item = clips[clip]
    item.graph ??= JSON.parse(strFromU8(gunzipSync(Uint8Array.from(atob(item.data), (c) => c.charCodeAt(0)))))
    const style = { ...formTable(ramps), settings: layerSettings(layers) }
    const { maps, report } = formPass(item.graph, size, style)
    for (const k of ['tones', 'joint'])
      maps[k] = maps[k].map((fill) => contour(fill, size, outline && style.ink))
    self.postMessage({ id, clip, maps, frames: report.frames })
  } catch (e) {
    self.postMessage({ id, error: e.message })
  }
}
