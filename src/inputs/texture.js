import {
  DataTexture,
  RepeatWrapping,
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  Vector2,
  Color,
} from 'three'
import { decode, convertIndexedToRgb } from 'fast-png'

// GLTFLoader normally uses DOM images. A CPU texture works identically in
// the worker and Node, without decoding external resources or needing WebGL.
export function cpuTextures(parser) {
  const modes = { 33071: ClampToEdgeWrapping, 33648: MirroredRepeatWrapping, 10497: RepeatWrapping }
  return {
    name: 'SpriteLoomPNG',
    loadTexture(index) {
      const t = parser.json.textures[index],
        source = parser.json.images?.[t.source]
      if (source?.mimeType !== 'image/png' || source.bufferView === undefined) return null
      return parser.getDependency('bufferView', source.bufferView).then((bytes) => {
        const header = new DataView(bytes)
        if (header.getUint32(16) * header.getUint32(20) > 16777216) throw Error('PNG 贴图超过 1600 万像素')
        const png = decode(bytes)
        const data = png.palette ? convertIndexedToRgb(png) : png.data
        if (!png.palette && png.depth !== 8) throw Error('请使用 8 位 PNG 贴图')
        const texture = new DataTexture(data, png.width, png.height)
        const s = parser.json.samplers?.[t.sampler]
        texture.wrapS = modes[s?.wrapS] ?? RepeatWrapping
        texture.wrapT = modes[s?.wrapT] ?? RepeatWrapping
        texture.flipY = false
        parser.associations.set(texture, { textures: index })
        return texture
      })
    },
  }
}

const ramps = new WeakMap()
function lookup(material) {
  if (ramps.has(material)) return ramps.get(material)
  const table = new Uint32Array(4 * 256 * 3)
  const color = new Color()
  for (let i = 0; i < 256; i++)
    for (let tone = 0; tone < 4; tone++) {
      const factor = [0.24, 0.56, 1, 1.45][tone]
      const rgb = color
        .setRGB(i / 255, i / 255, i / 255)
        .convertSRGBToLinear()
        .multiply(material.color)
        .multiplyScalar(factor)
        .getHex()
      const pos = tone * 768 + i
      table[pos] = rgb >>> 16
      table[pos + 256] = rgb & 0xff00
      table[pos + 512] = ((rgb & 255) << 16) | 0xff000000
    }
  ramps.set(material, table)
  return table
}

function texel(v, mode, n) {
  if (mode === RepeatWrapping) v -= Math.floor(v)
  else if (mode === MirroredRepeatWrapping) v = 1 - Math.abs((((v % 2) + 2) % 2) - 1)
  return Math.max(0, Math.min(n - 1, Math.floor(v * n)))
}

// Orthographic projection permits affine UV interpolation at each sample.
// Palette votes and motion group labels are still handled by the rasterizer.
export function textureSampler(geometry, material) {
  const map = material.map
  if (!map?.isDataTexture) return
  const uv = geometry.attributes[map.channel ? 'uv' + map.channel : 'uv']
  if (!uv) return
  const { width, height, data } = map.image
  const stride = data.length / (width * height),
    table = lookup(material)
  const coords = new Float32Array(uv.count * 2),
    v = new Vector2()
  if (map.matrixAutoUpdate) map.updateMatrix()
  for (let i = 0; i < uv.count; i++)
    v.fromBufferAttribute(uv, i)
      .applyMatrix3(map.matrix)
      .toArray(coords, 2 * i)
  function address(a, b, c, r, u, w) {
    const x = texel(coords[a] * r + coords[b] * u + coords[c] * w, map.wrapS, width)
    const y = texel(coords[a + 1] * r + coords[b + 1] * u + coords[c + 1] * w, map.wrapT, height)
    return (y * width + x) * stride
  }
  function shade(k, tone) {
    const p = tone * 768
    return (
      table[p + data[k]] |
      table[p + 256 + data[stride < 3 ? k : k + 1]] |
      table[p + 512 + data[stride < 3 ? k : k + 2]]
    )
  }
  function sample(a, b, c, r, u, w, tone) {
    return shade(address(a, b, c, r, u, w), tone)
  }
  function pigment(k) {
    return stride < 3 ? data[k] * 0x010101 : (data[k] << 16) | (data[k + 1] << 8) | data[k + 2]
  }
  // Only read by local traces. Never infer the source by inverting the
  // quantized, lit color. Grayscale and gray-alpha use the first channel.
  sample.size = [width, height]
  // Read-only surface studies use the same UV transform and material ramp.
  sample.uvAt = (vertex) => [coords[2 * vertex] * width, coords[2 * vertex + 1] * height]
  sample.pigmentAt = (index) => pigment(index * stride)
  sample.shadeAt = (index, band) => shade(index * stride, band) >>> 0
  sample.texel = (a, b, c, r, u, w) => address(a, b, c, r, u, w) / stride
  sample.source = (a, b, c, r, u, w) => {
    const k = address(a, b, c, r, u, w)
    const rgb = pigment(k)
    const index = k / stride
    return { color: '#' + rgb.toString(16).padStart(6, '0'), x: index % width, y: Math.floor(index / width) }
  }
  // The inverse screen transform maps a single shading slot to two
  // texture-space vectors. Only integrate if a slot spans >= 2 texels.
  sample.minified = (a, b, c, ux, uy, vx, vy, det) => {
    const du = (coords[b] - coords[a]) * width
    const dv = (coords[b + 1] - coords[a + 1]) * height
    const eu = (coords[c] - coords[a]) * width
    const ev = (coords[c + 1] - coords[a + 1]) * height
    const x = (du * vy - eu * uy) ** 2 + (dv * vy - ev * uy) ** 2
    const y = (eu * ux - du * vx) ** 2 + (ev * ux - dv * vx) ** 2
    return Math.max(x, y) >= 4 * det * det
  }
  return sample
}
