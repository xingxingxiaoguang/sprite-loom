import { Color } from 'three'
import { colorRamp } from './materials.js'

// A GLB material index is meaningful only together with the source digest.
// Multiple meshes (including loader-created material clones) can share it.
export function materialSlots({ scene, parser }) {
  const slots = new Map()
  scene.traverseVisible((node) => {
    if (!node.isMesh) return
    for (const material of [node.material].flat()) {
      const id = parser.associations.get(material)?.materials
      if (id === undefined) continue
      if (!slots.has(id)) slots.set(id, new Set())
      slots.get(id).add(material)
    }
  })
  return slots
}

export function describeSlots(slots) {
  return Array.from(slots, ([material, values]) => {
    const [m] = values
    const image = m.map?.image
    return {
      material,
      name: m.name,
      color: '#' + m.color.getHexString(),
      ...(image && { texture: [image.width, image.height] }),
    }
  }).sort((a, b) => a.material - b.material)
}

function rgb(value) {
  if (typeof value !== 'string' || !/^#[a-f\d]{6}$/i.test(value)) throw Error('配色需要 #RRGGBB')
  return parseInt(value.slice(1), 16)
}

export function bindPalette(slots, palette, sourceHash) {
  if (palette === undefined) return
  if (!sourceHash || palette?.sourceHash !== sourceHash)
    throw Error('配色与源文件不匹配，请重新确认 sourceHash')
  const { entries } = palette
  if (
    Object.keys(palette).some((k) => !['entries', 'sourceHash'].includes(k)) ||
    !Array.isArray(entries) ||
    !entries.length
  )
    throw Error('palette 需要非空 entries 和 sourceHash')
  const bindings = new Map()
  for (const entry of entries) {
    if (!entry || Object.keys(entry).some((k) => !['material', 'texel', 'color'].includes(k)))
      throw Error('配色条目仅支持 material、texel、color')
    const materials = slots.get(entry.material)
    if (!materials) throw Error('配色材质不存在，请核对 material 序号')
    const key = entry.texel === undefined ? null : rgb(entry.texel)
    const ramp = colorRamp(new Color(rgb(entry.color)))
    for (const m of materials) {
      if (!!m.map !== (key !== null)) throw Error('有贴图时必须指定源 texel，无贴图时请省略 texel')
      if (!bindings.has(m)) bindings.set(m, new Map())
      const table = bindings.get(m)
      if (table.has(key)) throw Error('重复的配色来源')
      table.set(key, ramp)
    }
  }
  return bindings
}
