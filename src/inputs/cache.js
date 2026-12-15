import { bufferLimit } from '../settings.js'
import { Matrix3, Vector3 } from 'three'
import { skinnedNormals, localNormal } from './skin.js'
import { batchesFor } from './materials.js'

export function captureBytes(count, frames) {
  const bytes = count * 24 * frames
  if (!count) throw new Error('未找到可用顶点')
  if (bytes > bufferLimit) throw new Error('顶点缓存超过 192 MiB，请减少总帧数或简化网格')
  return bytes
}

// The cache is the boundary between animation evaluation and motion fitting.
// It contains no Object3D, bone, hierarchy or animation track references.
export function captureGeometry(world, T, progress = () => {}) {
  const sources = [],
    layouts = []
  let count = 0,
    triangles = 0
  world.pose(0)
  world.scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    const geo = obj.geometry
    if (!geo.attributes.normal) geo.computeVertexNormals()
    const vertices = geo.attributes.position.count,
      index = geo.index?.array
    const batches = batchesFor(obj, world.surfaceRef)
    const layout = { start: count, count: vertices, faceStart: triangles, index, batches }
    layouts.push(layout)
    sources.push({ obj, layout, skin: obj.isSkinnedMesh ? skinnedNormals(obj) : null })
    count += vertices
    triangles += (index?.length || vertices) / 3
  })
  const bytes = captureBytes(count, T)
  const topology = new Uint32Array(triangles * 3)
  for (const { index, start, count, faceStart } of layouts) {
    for (let i = 0; i < (index?.length || count); i++)
      topology[faceStart * 3 + i] = start + (index ? index[i] : i)
  }
  const positions = [],
    normals = [],
    point = new Vector3(),
    normal = new Vector3(),
    nm = new Matrix3()
  for (let t = 0; t < T; t++) {
    world.pose(
      t / T,
      world.timeline?.sourceSeconds.length === T ? world.timeline.sourceSeconds[t] : undefined,
    )
    const p = new Float32Array(count * 3),
      v = new Float32Array(count * 3)
    for (const { obj, layout, skin } of sources) {
      nm.getNormalMatrix(obj.matrixWorld)
      skin?.update()
      for (let i = 0; i < layout.count; i++) {
        const j = (layout.start + i) * 3
        obj.getVertexPosition(i, point).applyMatrix4(obj.matrixWorld).toArray(p, j)
        if (skin) skin.normalAt(i, normal)
        else localNormal(obj, i, normal).applyNormalMatrix(nm)
        normal.toArray(v, j)
      }
    }
    positions.push(p)
    normals.push(v)
    progress((t + 1) / T)
  }
  return { positions, normals, topology, layouts, count, triangles, bytes }
}
