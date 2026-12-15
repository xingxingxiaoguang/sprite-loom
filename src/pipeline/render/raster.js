import * as T from 'three'
import { primitiveMap, resolvePixels } from './resolve.js'
import { innerEdges } from './inner.js'

// Vertices are projected once per pose. The two paths share geometry, depth
// testing, palette and coverage filtering. Only the sampling phase changes.
const temp = new T.Vector3(),
  normal = new T.Vector3()
const light = new T.Vector3(-0.55, 0.725, 0.416).normalize()
function screenMatrix(camera, n) {
  const vp = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const viewport = new T.Matrix4().makeScale(n / 2, -n / 2, -1)
  viewport.setPosition(n / 2, n / 2, 0).multiply(vp)
  return viewport
}
// The diagnostic projection uses this exact grid and depth convention.
export const depthEpsilon = 1e-10
export const snap = (coordinate, S) => Math.round(coordinate * S * 4096) / 4096
export const toneBand = (tone) => (tone < -0.14 ? 0 : tone < 0.22 ? 1 : tone < 0.68 ? 2 : 3)

function createPass(n, S, meshes, inner, integrate = false) {
  const H = n * S
  const surface = inner?.innerCrease ? new Float32Array(H * H * 3) : null
  const depth = new Float64Array(H * H),
    faces = new Uint32Array(H * H),
    rgba = new Uint32Array(H * H)
  const bands = integrate ? new Uint8Array(H * H) : null
  // Diagnostic tiles use global sample coordinates and a local depth buffer.
  // Clipping the scan bounds preserves rounding and the triangle draw order.
  function raster(aligned, normals, mask, left = 0, top = 0) {
    const offset = top * H + left
    depth.fill(-Infinity)
    faces.fill(0)
    for (const { index, batches, data: v, offsets, faceStart, start: first } of meshes) {
      const delta = aligned ? offsets : null
      for (const { start, count, ramp, sample } of batches) {
        for (let i = start; i < start + count; i += 3) {
          const a = (index ? index[i] : i) * 4,
            b = (index ? index[i + 1] : i + 1) * 4,
            c = (index ? index[i + 2] : i + 2) * 4
          // Fixed subpixel precision avoids numerical changes exactly on an edge.
          const ax = snap(v[a] + (delta ? delta[a >> 1] : 0), S),
            ay = snap(v[a + 1] + (delta ? delta[(a >> 1) + 1] : 0), S)
          const bx = snap(v[b] + (delta ? delta[b >> 1] : 0), S),
            by = snap(v[b + 1] + (delta ? delta[(b >> 1) + 1] : 0), S)
          const cx = snap(v[c] + (delta ? delta[c >> 1] : 0), S),
            cy = snap(v[c + 1] + (delta ? delta[(c >> 1) + 1] : 0), S)
          const ux = bx - ax,
            uy = by - ay,
            vx = cx - ax,
            vy = cy - ay
          const det = ux * vy - uy * vx
          if (Math.abs(det) < 1e-9) continue
          const x0 = Math.max(left, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
            x1 = Math.min(left + H - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
          const y0 = Math.max(top, Math.ceil(Math.min(ay, by, cy) - 0.5)),
            y1 = Math.min(top + H - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
          if (x0 > x1 || y0 > y1) continue
          const mark = bands && (S === 16 || sample?.minified?.(a >> 1, b >> 1, c >> 1, ux, uy, vx, vy, det))
          // The first pass scans the whole box. During refinement skip
          // unrequested cells before entering either subpixel loop.
          for (let y = y0; y <= y1; ) {
            const row = Math.floor(y / S)
            const bottom = mask ? Math.min(y1, (row + 1) * S - 1) : y1
            for (let x = x0; x <= x1; ) {
              const col = Math.floor(x / S)
              const right = mask ? Math.min(x1, (col + 1) * S - 1) : x1
              if (!mask || mask[row * n + col]) {
                for (let sy = y; sy <= bottom; sy++)
                  for (let sx = x; sx <= right; sx++) {
                    const rx = sx + 0.5 - ax,
                      ry = sy + 0.5 - ay
                    const u = (rx * vy - ry * vx) / det,
                      w = (ry * ux - rx * uy) / det,
                      r = 1 - u - w
                    if (u < 0 || w < 0 || r < -1e-9) continue
                    const k = sy * H + sx - offset,
                      z = v[a + 2] * r + v[b + 2] * u + v[c + 2] * w
                    if (z <= depth[k] + depthEpsilon) continue
                    const tone = v[a + 3] * r + v[b + 3] * u + v[c + 3] * w
                    depth[k] = z
                    if (aligned && surface) {
                      const ia = (first + (a >> 2)) * 3
                      const ib = (first + (b >> 2)) * 3
                      const ic = (first + (c >> 2)) * 3
                      const nx = normals[ia] * r + normals[ib] * u + normals[ic] * w
                      const ny = normals[ia + 1] * r + normals[ib + 1] * u + normals[ic + 1] * w
                      const nz = normals[ia + 2] * r + normals[ib + 2] * u + normals[ic + 2] * w
                      normal
                        .set(nx, ny, nz)
                        .normalize()
                        .toArray(surface, 3 * k)
                    }
                    faces[k] = faceStart + i / 3 + 1
                    const band = toneBand(tone)
                    if (bands) bands[k] = mark ? band + 1 : 0
                    rgba[k] = sample ? sample(a >> 1, b >> 1, c >> 1, r, u, w, band) : ramp[band]
                  }
              }
              x = right + 1
            }
            y = bottom + 1
          }
        }
      }
    }
    return { faces, rgba, depth, surface, bands }
  }
  return raster
}

// The base grid alone decides visibility. Approximate the area of the
// current shading slot with samples on the same visible triangle and band.
// No matched samples means the original texture lookup stays in place.
function integrateSlots(grid, detail, n, S) {
  const width = n * S,
    high = n * 16,
    span = 4
  for (let k = 0; k < grid.faces.length; k++) {
    const face = grid.faces[k],
      band = grid.bands[k]
    if (!face || !band) continue
    const start = (Math.floor(k / width / (S / 4)) * high + Math.floor((k % width) / (S / 4))) * span
    let red = 0,
      green = 0,
      blue = 0,
      hits = 0
    for (let j = 0; j < span; j++) {
      const row = start + j * high
      for (let i = row; i < row + span; i++) {
        if (detail.faces[i] !== face || detail.bands[i] !== band) continue
        const c = detail.rgba[i]
        red += c & 255
        green += (c >> 8) & 255
        blue += (c >> 16) & 255
        hits++
      }
    }
    if (hits)
      grid.rgba[k] =
        0xff000000 |
        Math.round(red / hits) |
        (Math.round(green / hits) << 8) |
        (Math.round(blue / hits) << 16)
  }
}

// Raw and stabilized samples share the immutable vertex cache.
export function cacheRaster(cache, fit, camera, n, S, referenceFaces = null, inner = null) {
  const projection = screenMatrix(camera, n),
    data = new Float64Array(cache.count * 4)
  const offsets = new Float64Array(cache.count * 2)
  const meshes = cache.layouts.map((l) => ({
    ...l,
    data: data.subarray(l.start * 4, (l.start + l.count) * 4),
    offsets: offsets.subarray(l.start * 2),
  }))
  // Convert orthographic NDC depth gaps to a common 64 px reference scale.
  const depthScale = ((camera.far - camera.near) * 32 * camera.zoom) / (camera.right - camera.left)
  const resolve = resolvePixels(n, S, primitiveMap(cache), fit?.faces, referenceFaces)
  const integrate = S === 4 && meshes.some((m) => m.batches.some((b) => b.sample?.minified))
  const pass = createPass(n, S, meshes, inner, integrate)
  const mask16 = integrate ? new Uint8Array(n * n) : null
  let normals, dense, tiles, detailPass
  function raster(aligned, inspect) {
    let fine, refined, detail
    const grid = pass(aligned, normals)
    if (integrate) {
      mask16.fill(0)
      const width = n * S
      for (let k = 0; k < grid.faces.length; k++)
        if (grid.faces[k] && grid.bands[k])
          mask16[Math.floor(k / (width * S)) * n + Math.floor((k % width) / S)] = 1
      if (mask16.includes(1)) {
        detailPass ??= createPass(n, 16, meshes, null, true)
        detail = detailPass(aligned, normals, mask16)
        integrateSlots(grid, detail, n, S)
      }
    }
    const sample = resolve(grid, (mask) => {
      refined = mask
      dense ??= createPass(n, S * 2, meshes, null, integrate)
      fine = dense(aligned, normals, mask)
      if (detail) integrateSlots(fine, detail, n, 2 * S)
      return fine
    })
    if (aligned && inner) sample.edges = innerEdges(grid.depth, grid.surface, n, S, depthScale, inner)
    // Borrowed scratch views are valid only during this synchronous call.
    if (inspect) {
      const tile = (x, y, density) => {
        tiles ??= new Map()
        if (!tiles.has(density)) tiles.set(density, createPass(1, density, meshes, null))
        return tiles.get(density)(aligned, normals, null, x * density, y * density)
      }
      inspect({ sample, grid, fine, refined, tile, data, delta: aligned ? offsets : null })
    }
    return sample
  }
  function project(t) {
    normals = cache.normals[t]
    const points = cache.positions[t],
      track = fit?.tracks[t]
    for (let k = 0; k < cache.count; k++) {
      const i = 4 * k
      temp.fromArray(points, 3 * k).applyMatrix4(projection)
      if (track) {
        const shift = track[fit.ids[k]]
        offsets[k * 2] = shift.dx * fit.weights[k]
        offsets[k * 2 + 1] = shift.dy * fit.weights[k]
      }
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
