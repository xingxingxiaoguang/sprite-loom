import { Matrix3, Matrix4, Vector3 } from 'three'

const morphNormal = new Vector3()
export function localNormal(mesh, i, out) {
  const geo = mesh.geometry
  out.fromBufferAttribute(geo.attributes.normal, i)
  const targets = geo.morphAttributes.normal
  if (targets) {
    let base = 1
    if (!geo.morphTargetsRelative) for (const w of mesh.morphTargetInfluences) base -= w
    out.multiplyScalar(base)
    for (let j = 0; j < targets.length; j++) {
      const w = mesh.morphTargetInfluences[j]
      if (w) out.addScaledVector(morphNormal.fromBufferAttribute(targets[j], i), w)
    }
  }
  return out
}

// Keep a shared vertex continuous at joints. Rigidly weighted vertices get
// the exact motion of their bone, while flexible ones blend the corrections.
export function bindSkin(mesh, groupId) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  const { bones } = mesh.skeleton
  const count = skinIndex.count
  const ids = new Uint16Array(count * 4)
  const weights = new Float32Array(count * 4)
  const offsets = new Float64Array(count * 2)
  const skin = skinnedNormals(mesh)
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j)
      if (w <= 0) continue
      const bone = bones[skinIndex.getComponent(i, j)]
      ids[i * 4 + j] = groupId(bone)
      weights[i * 4 + j] = w
    }
  }
  function update(groups) {
    skin.update()
    offsets.fill(0)
    for (let k = 0; k < weights.length; k++) {
      if (!weights[k]) continue
      const g = groups[ids[k]],
        q = (k >> 2) * 2
      offsets[q] += g.dx * weights[k]
      offsets[q + 1] += g.dy * weights[k]
    }
  }
  // This label is used only to associate contour evidence over time.
  const scores = new Float32Array(512)
  function faceGroup(a, b, c) {
    let max = 0,
      id = 0
    for (const k of [a, b, c])
      for (let i = k; i < k + 4; i++) {
        const sum = (scores[ids[i]] += weights[i])
        if (sum > max) {
          max = sum
          id = ids[i]
        }
      }
    for (const k of [a, b, c]) for (let i = k; i < k + 4; i++) scores[ids[i]] = 0
    return id
  }
  return { offsets, normalAt: skin.normalAt, faceGroup, update }
}

// Animation evaluation only. No motion group IDs enter the normal transform.
export function skinnedNormals(mesh) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  const { bones, boneInverses } = mesh.skeleton
  const normals = bones.map(() => new Matrix3())
  const v = new Vector3(),
    matrix = new Matrix4()
  function update() {
    for (let j = 0; j < bones.length; j++) {
      matrix.multiplyMatrices(bones[j].matrixWorld, boneInverses[j]).multiply(mesh.bindMatrix)
      normals[j].getNormalMatrix(matrix)
    }
  }
  function normalAt(i, out) {
    out.set(0, 0, 0)
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j)
      if (!w) continue
      localNormal(mesh, i, v)
      v.applyMatrix3(normals[skinIndex.getComponent(i, j)])
      out.addScaledVector(v, w)
    }
    return out.normalize()
  }
  return { update, normalAt }
}
