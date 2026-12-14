import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// A real morph-only control. All four regions share one geometry, one
// transform and one visibility state. There are no bone or node tracks.
export function mushroomClip({ ball, disk }, squashFrames = 0) {
  const root = new T.Group(),
    parts = [],
    materials = [],
    ranges = []
  function add(index, build) {
    const tmp = new T.Group()
    build(tmp)
    tmp.updateMatrixWorld()
    tmp.traverse((obj) => {
      if (!obj.isMesh) return
      const geo = obj.geometry
      geo.applyMatrix4(obj.matrixWorld)
      geo.deleteAttribute('uv')
      parts.push(geo)
      ranges.push([index, geo.attributes.position.count])
      materials.push(obj.material)
    })
  }
  add(-1, (p) => {
    disk(p, 'timber', 0, -19, 0, 29, 6).scale.z = 0.65
    disk(p, 'leaf', 0, -15, 0, 30, 4).scale.z = 0.66
    for (let i = 0; i < 5; i++) {
      const x = [-24, -11, 10, 19, 24][i],
        z = [1, 9, 10, 6, -1][i]
      for (const side of [-1, 1]) ball(p, 'leaf', x + side * 1.2, -12, z, 3, 6, 3).rotation.z = -side * 0.63
      if (i % 2 === 1) ball(p, 'gold', x, -10, z + 0.3, 3.5, 3.5, 3.5)
    }
  })
  function mushroom(id, x, z, s, color) {
    add(id, (p) => {
      p.position.set(x, -13, z)
      p.scale.setScalar(s)
      ball(p, 'cream', 0, 8, 0, 17, 19, 14)
      for (const d of [-1, 1]) {
        ball(p, 'glass', d * 3.2, 8.7, 6.5, 2.6, 4.1, 2.4)
        ball(p, 'silk', d * 5.4, 6.4, 5.1, 2.4, 1.45, 1.4)
        ball(p, 'cream', d * 8, 5, 0, 4.6, 5.5, 5)
      }
      ball(p, 'shell', 0, 15, 0, 29, 6, 25)
      const rim = ball(p, color, 0, 15, 0, 30, 4, 26)
      const cap = new T.Mesh(new T.SphereGeometry(1, 28, 12, 0, 2 * Math.PI, 0, Math.PI / 2), rim.material)
      cap.position.y = 15
      cap.scale.set(15, 14, 13)
      p.add(cap)
      for (const [angle, elev, radius] of [
        [-0.94, 0.32, 3],
        [0.15, 0.68, 3.5],
        [1.11, 0.36, 2.8],
        [-1.7, 0.98, 2.6],
        [2.9, 0.54, 3.3],
      ]) {
        const spot = ball(
          p,
          'cream',
          14.3 * Math.sin(angle) * Math.cos(elev),
          15 + 13.5 * Math.sin(elev),
          12.4 * Math.cos(angle) * Math.cos(elev),
          radius * 2,
          radius * 2,
          2.4,
        )
        spot.rotation.order = 'YXZ'
        spot.rotation.y = angle
        spot.rotation.x = -elev
      }
    })
  }
  mushroom(0, 0, -6, 1.1, 'red')
  mushroom(1, -18, 4, 0.68, 'teal')
  mushroom(2, 16, 6, 0.72, 'gold')
  const geo = mergeGeometries(parts, true)
  const total = geo.attributes.position.count
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = [0, 1, 2].map((id) => {
    const offsets = new Float32Array(total * 3)
    let start = 0
    for (const [target, count] of ranges) {
      if (target === id) for (let k = start; k < start + count; k++) offsets[3 * k + 1] = id === 0 ? 11 : 8
      start += count
    }
    return new T.BufferAttribute(offsets, 3)
  })
  const mesh = new T.Mesh(geo, materials)
  root.add(mesh)
  let updateSquash
  function animate(t) {
    updateSquash?.(t)
    for (let i = 0; i < 3; i++)
      mesh.morphTargetInfluences[i] = (0.5 + 0.5 * Math.cos(t * 2 - (i * 2 * Math.PI) / 3)) ** 2
  }
  if (squashFrames) {
    const original = mesh.getVertexPosition
    const duration = Math.max(2, Math.floor(squashFrames / 4) + 1)
    const amounts = [0.06, 0.12, 0.18, 0.22, 0.18, 0.12, 0.06]
    let amount = 0
    mesh.getVertexPosition = function (i, v) {
      original.call(this, i, v)
      if (amount && geo.morphAttributes.position[0].getY(i)) {
        const height = Math.max(0, geo.attributes.position.getY(i) + 4)
        v.y = Math.fround(v.y) - height * amount
        v.x += geo.attributes.position.getX(i) * Math.min(1, height / 8) * amount * 0.6
      }
      return v
    }
    updateSquash = (t) => {
      const i = Math.round((t * squashFrames) / (2 * Math.PI)) - Math.floor(squashFrames / 8)
      amount = i >= 0 && i < duration ? amounts[Math.round((6 * i) / (duration - 1))] : 0
    }
  }
  return { root, animate, center: 4.8, yaw: -0.08, pitch: 0.2, extent: 74 }
}
