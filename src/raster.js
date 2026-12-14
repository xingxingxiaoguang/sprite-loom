import * as T from 'three'
import { textureSampler } from './texture.js'
import { bindSkin, localNormal } from './skin.js'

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
export function makeRaster(world, n, S, frames, referenceFaces = null) {
  const { scene, pose, camera } = world
  const viewport = screenMatrix(camera, n)
  pose(0)
  // A mesh inherits the deepest animated ancestor. Fixed decorations share
  // that ancestor's phase, even when their own geometry origins differ.
  const initial = new Map(),
    moving = new Set()
  scene.traverseVisible((o) => initial.set(o, o.matrix.clone()))
  for (let i = 1; i < frames; i++) {
    pose(i / frames)
    initial.forEach((m, o) => {
      if (!moving.has(o) && !o.matrix.equals(m)) moving.add(o)
    })
  }
  pose(0)
  const groups = [],
    meshes = [],
    handles = new Map()
  let triangles = 0,
    deformed = false
  function idFor(obj) {
    if (!handles.has(obj)) {
      const id = groups.length
      if (id >= 512) throw new Error('独立运动组过多，请减少到 512 组以内')
      handles.set(obj, id)
      const base = temp.setFromMatrixPosition(obj.matrixWorld).applyMatrix4(viewport).clone()
      groups.push({ obj, base, x: 0, y: 0, dx: 0, dy: 0 })
    }
    return handles.get(obj)
  }
  function motionGroup(obj) {
    let pivot = obj
    while (pivot.parent && !moving.has(pivot) && pivot !== world.root) pivot = pivot.parent
    return idFor(pivot)
  }
  scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    const skin = obj.isSkinnedMesh ? bindSkin(obj, motionGroup) : null
    const id = skin ? 0 : motionGroup(obj)
    const geo = obj.geometry
    if (!geo.attributes.normal) geo.computeVertexNormals()
    const count = geo.attributes.position.count,
      index = geo.index?.array
    const batches = batchesFor(obj)
    const owners = skin ? new Uint16Array((index?.length || count) / 3) : null
    if (skin) {
      for (let j = 0; j < owners.length; j++) {
        const i = j * 3
        owners[j] = skin.faceGroup(
          (index ? index[i] : i) * 4,
          (index ? index[i + 1] : i + 1) * 4,
          (index ? index[i + 2] : i + 2) * 4,
        )
      }
    }
    meshes.push({
      obj,
      id,
      index,
      batches,
      skin,
      offsets: skin?.offsets,
      owners,
      reference: referenceFaces?.subarray(triangles),
      data: new Float64Array(count * 4),
    })
    triangles += (index?.length || count) / 3
    if (obj.isSkinnedMesh || obj.morphTargetInfluences?.length) deformed = true
  })
  if (!groups.length) throw new Error('没有可见的网格或有效的蒙皮权重')
  const projection = new T.Matrix4(),
    nm = new T.Matrix3()
  function project(frame) {
    pose(frame / frames)
    for (const g of groups) {
      temp.setFromMatrixPosition(g.obj.matrixWorld).applyMatrix4(viewport).sub(g.base)
      g.x = Math.round(temp.x)
      g.y = Math.round(temp.y)
      g.dx = g.x - temp.x
      g.dy = g.y - temp.y
    }
    for (const { obj, data, skin } of meshes) {
      if (skin) skin.update(groups)
      projection.multiplyMatrices(viewport, obj.matrixWorld)
      nm.getNormalMatrix(obj.matrixWorld)
      for (let i = 0, j = 0; i < data.length / 4; i++, j += 4) {
        obj.getVertexPosition(i, temp).applyMatrix4(projection)
        if (skin) skin.normalAt(i, normal)
        else localNormal(obj, i, normal).applyNormalMatrix(nm)
        data[j] = temp.x
        data[j + 1] = temp.y
        data[j + 2] = temp.z
        data[j + 3] = normal.dot(light)
      }
    }
  }
  const raster = createPass(n, S, meshes, groups, !!referenceFaces)
  return { project, raster, groups, triangles, deformed }
}

function createPass(n, S, meshes, groups, reference = false) {
  const H = n * S
  const region = reference ? new Uint16Array(H * H) : null
  const depth = new Float64Array(H * H),
    owners = new Uint16Array(H * H),
    rgba = new Uint32Array(H * H)
  function raster(aligned) {
    depth.fill(-Infinity)
    owners.fill(0)
    for (const { id, index, batches, data: v, offsets, reference: labels, owners: faceOwners } of meshes) {
      const delta = aligned ? offsets : null
      const offX = aligned ? groups[id].dx : 0,
        offY = aligned ? groups[id].dy : 0
      for (const { start, count, ramp, sample } of batches) {
        for (let i = start; i < start + count; i += 3) {
          const a = (index ? index[i] : i) * 4,
            b = (index ? index[i + 1] : i + 1) * 4,
            c = (index ? index[i + 2] : i + 2) * 4
          // Fixed subpixel precision avoids numerical changes exactly on an edge.
          const ax = Math.round((v[a] + (delta ? delta[a >> 1] : offX)) * S * 4096) / 4096,
            ay = Math.round((v[a + 1] + (delta ? delta[(a >> 1) + 1] : offY)) * S * 4096) / 4096
          const bx = Math.round((v[b] + (delta ? delta[b >> 1] : offX)) * S * 4096) / 4096,
            by = Math.round((v[b + 1] + (delta ? delta[(b >> 1) + 1] : offY)) * S * 4096) / 4096
          const cx = Math.round((v[c] + (delta ? delta[c >> 1] : offX)) * S * 4096) / 4096,
            cy = Math.round((v[c + 1] + (delta ? delta[(c >> 1) + 1] : offY)) * S * 4096) / 4096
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
              owners[k] = (faceOwners ? faceOwners[i / 3] : id) + 1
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

// A and B read the same immutable sampled geometry. Only B adds the fitted
// 2D offsets at rasterization. Neither stream re-evaluates the source rig.
export function cacheRaster(cache, fit, camera, n, S, referenceFaces = null) {
  const projection = screenMatrix(camera, n),
    data = new Float64Array(cache.count * 4)
  const offsets = new Float64Array(cache.count * 2)
  const meshes = cache.layouts.map((l) => ({
    ...l,
    id: 0,
    data: data.subarray(l.start * 4, (l.start + l.count) * 4),
    owners: fit.faces.subarray(l.faceStart),
    reference: referenceFaces?.subarray(l.faceStart),
    offsets: offsets.subarray(l.start * 2),
  }))
  const raster = createPass(n, S, meshes, [{ dx: 0, dy: 0 }], !!referenceFaces)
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
