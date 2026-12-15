import * as T from 'three'
import { textureSampler } from './texture.js'

const pack = (c) => 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >>> 16)
export function colorRamp(c) {
  return [0.24, 0.56, 1, 1.45].map((f) => pack(c.clone().multiplyScalar(f).getHex()))
}
function palette(material) {
  if (material.userData.ramp) return material.userData.ramp.map((c) => pack(parseInt(c.substring(1), 16)))
  return colorRamp(material.color || new T.Color(0xe6e6e6))
}
export function batchesFor(obj, bindings) {
  const geo = obj.geometry,
    count = geo.attributes.position.count,
    index = geo.index?.array
  const materials = Array.isArray(obj.material) ? obj.material : [obj.material]
  const parts =
    materials.length > 1 ? geo.groups : [{ start: 0, count: index?.length || count, materialIndex: 0 }]
  const batches = parts.map((p) => {
    const m = materials[p.materialIndex] || materials[0]
    const sample = textureSampler(geo, m)
    const display = bindings?.get(m)
    if (display && m.map && !sample) throw Error('配色需要可采样的 PNG 贴图和对应 UV')
    return { ...p, ramp: palette(m), ...(sample && { sample }), ...(display && { display }) }
  })
  return batches
}
