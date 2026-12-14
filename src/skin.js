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
