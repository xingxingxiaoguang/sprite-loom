import * as T from 'three'
import { textureSampler } from './texture.js'

// Vertices are projected once per pose. The two paths share geometry, depth
// testing, palette and coverage filtering. Only the sampling phase changes.
const temp = new T.Vector3(),
  normal = new T.Vector3()
const light = new T.Vector3(-0.55, 0.725, 0.416).normalize()
const pack = (c) => 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >>> 16)
function palette(material) {
  if (material.userData.ramp) return material.userData.ramp.map((c) => pack(parseInt(c.substring(1), 16)))
  const c = material.color || new T.Color(0xe6e6e6)
  return [0.24, 0.56, 1, 1.45].map((f) => pack(c.clone().multiplyScalar(f).getHex()))
}
export function batchesFor(obj) {
  const geo = obj.geometry,
    count = geo.attributes.position.count,
    index = geo.index?.array
  const materials = Array.isArray(obj.material) ? obj.material : [obj.material]
  const parts =
    materials.length > 1 ? geo.groups : [{ start: 0, count: index?.length || count, materialIndex: 0 }]
  const batches = parts.map((p) => {
    const m = materials[p.materialIndex] || materials[0]
    const sample = textureSampler(geo, m)
    return { ...p, ramp: palette(m), ...(sample ? { sample } : {}) }
  })
  return batches
}
function screenMatrix(camera, n) {
  const vp = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const viewport = new T.Matrix4().makeScale(n / 2, -n / 2, -1)
  viewport.setPosition(n / 2, n / 2, 0).multiply(vp)
  return viewport
}
function createPass(n, S, meshes, reference = false) {
  const H = n * S
  const region = reference ? new Uint16Array(H * H) : null
  const depth = new Float64Array(H * H),
    owners = new Uint16Array(H * H),
    rgba = new Uint32Array(H * H)
  function raster(aligned) {
    depth.fill(-Infinity)
    owners.fill(0)
    for (const { index, batches, data: v, offsets, reference: labels, owners: faceOwners } of meshes) {
      const delta = aligned ? offsets : null
      for (const { start, count, ramp, sample } of batches) {
        for (let i = start; i < start + count; i += 3) {
          const a = (index ? index[i] : i) * 4,
            b = (index ? index[i + 1] : i + 1) * 4,
            c = (index ? index[i + 2] : i + 2) * 4
          // Fixed subpixel precision avoids numerical changes exactly on an edge.
          const ax = Math.round((v[a] + (delta ? delta[a >> 1] : 0)) * S * 4096) / 4096,
            ay = Math.round((v[a + 1] + (delta ? delta[(a >> 1) + 1] : 0)) * S * 4096) / 4096
          const bx = Math.round((v[b] + (delta ? delta[b >> 1] : 0)) * S * 4096) / 4096,
            by = Math.round((v[b + 1] + (delta ? delta[(b >> 1) + 1] : 0)) * S * 4096) / 4096
          const cx = Math.round((v[c] + (delta ? delta[c >> 1] : 0)) * S * 4096) / 4096,
            cy = Math.round((v[c + 1] + (delta ? delta[(c >> 1) + 1] : 0)) * S * 4096) / 4096
          const ux = bx - ax,
            uy = by - ay,
            vx = cx - ax,
            vy = cy - ay
          const det = ux * vy - uy * vx
          if (Math.abs(det) < 1e-9) continue
          const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
            x1 = Math.min(H - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
          const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
            y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
          for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
              const rx = x + 0.5 - ax,
                ry = y + 0.5 - ay
              const u = (rx * vy - ry * vx) / det,
                w = (ry * ux - rx * uy) / det,
                r = 1 - u - w
              if (u < 0 || w < 0 || r < -1e-9) continue
              const k = y * H + x,
                z = v[a + 2] * r + v[b + 2] * u + v[c + 2] * w
              if (z <= depth[k] + 1e-10) continue
              const tone = v[a + 3] * r + v[b + 3] * u + v[c + 3] * w
              depth[k] = z
              owners[k] = faceOwners[i / 3] + 1
              if (region) region[k] = labels[i / 3] + 1
              const band = tone < -0.14 ? 0 : tone < 0.22 ? 1 : tone < 0.68 ? 2 : 3
              rgba[k] = sample ? sample(a >> 1, b >> 1, c >> 1, r, u, w, band) : ramp[band]
            }
        }
      }
    }
    const regions = region ? new Uint16Array(n * n) : null
    const cover = new Float32Array(n * n),
      owner = new Uint16Array(n * n),
      color = new Uint32Array(n * n)
    const colors = new Uint32Array(S * S),
      freq = new Uint8Array(S * S),
      ids = new Uint16Array(S * S)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const q = y * n + x
        let hits = 0,
          unique = 0,
          best = 0
        for (let sy = 0; sy < S; sy++)
          for (let sx = 0; sx < S; sx++) {
            const k = (y * S + sy) * H + x * S + sx
            if (!owners[k]) continue
            hits++
            let j = 0
            while (j < unique && (colors[j] !== rgba[k] || ids[j] !== owners[k])) j++
            if (j === unique) {
              colors[j] = rgba[k]
              ids[j] = owners[k]
              freq[j] = 0
              unique++
            }
            if (++freq[j] > best) {
              if (region) regions[q] = region[k]
              best = freq[j]
              owner[q] = owners[k]
              color[q] = rgba[k]
            }
          }
        cover[q] = hits / (S * S)
      }
    return { cover, owner, color, regions }
  }
  return raster
}

// Raw and stabilized samples share the immutable vertex cache.
export function cacheRaster(cache, fit, camera, n, S, referenceFaces = null) {
  const projection = screenMatrix(camera, n),
    data = new Float64Array(cache.count * 4)
  const offsets = new Float64Array(cache.count * 2)
  const meshes = cache.layouts.map((l) => ({
    ...l,
    data: data.subarray(l.start * 4, (l.start + l.count) * 4),
    owners: fit.faces.subarray(l.faceStart),
    reference: referenceFaces?.subarray(l.faceStart),
    offsets: offsets.subarray(l.start * 2),
  }))
  const raster = createPass(n, S, meshes, !!referenceFaces)
  function project(t) {
    const points = cache.positions[t],
      normals = cache.normals[t],
      track = fit.tracks[t]
    for (let k = 0; k < cache.count; k++) {
      const i = 4 * k
      temp.fromArray(points, 3 * k).applyMatrix4(projection)
      const shift = track[fit.ids[k]]
      offsets[k * 2] = shift.dx * fit.weights[k]
      offsets[k * 2 + 1] = shift.dy * fit.weights[k]
      data[i] = temp.x
      data[i + 1] = temp.y
      data[i + 2] = temp.z
      data[i + 3] = normal
        .fromArray(normals, k * 3)
        .normalize()
        .dot(light)
    }
  }
  return { project, raster }
}
