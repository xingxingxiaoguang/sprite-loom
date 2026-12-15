// GLB exporters often split the vertices of a flat-shaded solid at every
// edge. Join exact bind-pose positions within one primitive only. Number
// islands in triangle order, before sampling any animation or direction.
function islandsOf({ index, attributes: { position } }) {
  const vertices = index?.array
  const length = vertices?.length ?? position.count
  const ids = new Uint32Array(length / 3)
  const parent = new Uint32Array(ids.length)
  const first = new Map()
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < length; i++) {
    const face = Math.floor(i / 3)
    if (i % 3 === 0) parent[face] = face
    const j = vertices ? vertices[i] : i
    const key = [position.getX(j), position.getY(j), position.getZ(j)].join()
    if (first.has(key)) parent[root(face)] = root(first.get(key))
    else first.set(key, face)
  }
  const lookup = new Map()
  for (let face = 0; face < ids.length; face++) {
    const id = root(face)
    if (!lookup.has(id)) lookup.set(id, lookup.size)
    ids[face] = lookup.get(id)
  }
  return { ids, count: lookup.size }
}

export async function sourceDigest(file) {
  const digest = await crypto.subtle.digest('SHA-256', file)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

// Four-connected equal-color texels. Use the first texel's linear address
// as the source key, independent of visibility, UV wrapping and pose.
function texelRegions({ width, height, data }) {
  const parent = new Uint32Array(width * height)
  const stride = data.length / parent.length
  const same = (i, j) => {
    for (let c = 0; c < (stride < 3 ? 1 : 3); c++)
      if (data[i * stride + c] !== data[j * stride + c]) return false
    return true
  }
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < parent.length; i++) {
    parent[i] = i % width && same(i, i - 1) ? root(i - 1) : i
    if (i >= width && same(i, i - width)) {
      const a = parent[i],
        b = root(i - width)
      parent[Math.max(a, b)] = Math.min(a, b)
    }
  }
  for (let i = 0; i < parent.length; i++) parent[i] = root(i)
  return parent
}

// A source key is only meaningful within the exact GLB. Refuse duplicated
// instances: their projections could otherwise compete for the same dot.
export function bindDetails({ scene, parser }, details, hash) {
  const scan = details === 'scan'
  if (
    !scan &&
    (!details ||
      details.sourceHash !== hash ||
      Object.keys(details).some((k) => !['sourceHash', 'pins'].includes(k)) ||
      !Array.isArray(details.pins) ||
      !details.pins.length)
  )
    throw Error('details 需要 scan 或匹配当前源的 sourceHash 和非空 pins')
  const textures = new Map(),
    refs = new Map(),
    sources = new Map()
  scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    const { meshes, primitives } = parser.associations.get(obj) ?? {}
    const prefix = meshes + '/' + primitives
    if (!Number.isInteger(meshes) || !Number.isInteger(primitives) || sources.has(prefix))
      throw Error('details 需要唯一的源网格与图元，暂不支持共用网格实例')
    const { ids, count } = islandsOf(obj.geometry)
    const map = obj.material.map
    if (map && (!map.isDataTexture || !obj.geometry.attributes[map.channel ? 'uv' + map.channel : 'uv']))
      throw Error('details 需要可读取的贴图与 UV')
    if (map && !textures.has(map.image)) textures.set(map.image, texelRegions(map.image))
    const regions = textures.get(map?.image)
    const names = Array.from({ length: count }, (_, i) => prefix + '/' + i)
    sources.set(prefix, { count, regions })
    refs.set(obj, {
      tag: (i, sample, a, b, c, r, u, w) => {
        const name = names[ids[i / 3]]
        return regions ? name + '/' + regions[sample.texel(a, b, c, r, u, w)] : name
      },
    })
  })
  function valid(key) {
    if (typeof key !== 'string' || !/^\d+\/\d+\/\d+(?:\/\d+)?$/.test(key)) return false
    const [m, p, i, t] = key.split('/').map(Number)
    const src = sources.get(m + '/' + p)
    return (
      src &&
      i < src.count &&
      key.split('/').map(Number).join('/') === key &&
      (src.regions ? t !== undefined && src.regions[t] === t : t === undefined)
    )
  }
  if (!scan) {
    const seen = new Set()
    for (const pin of details.pins) {
      if (
        !pin ||
        Object.keys(pin).some((k) => !['detail', 'over', 'weight'].includes(k)) ||
        !valid(pin.detail) ||
        !Array.isArray(pin.over) ||
        !pin.over.length ||
        !pin.over.every(valid) ||
        new Set(pin.over).size !== pin.over.length ||
        seen.has(pin.detail)
      )
        throw Error('details 的源块无效或重复，请重新扫描')
      if (!Number.isInteger(pin.weight) || pin.weight < 1 || pin.weight > 64)
        throw Error('details 权重 weight 需要 1 到 64 之间的整数')
      seen.add(pin.detail)
    }
    if (details.pins.some((pin) => pin.over.some((id) => seen.has(id)))) throw Error('details 不允许相互覆盖')
  }
  return (obj) => refs.get(obj)
}
