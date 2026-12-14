// Procedural controls. No asset library or local files required.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mushroomClip } from './morph.js'

const colors = {
  orange: ['#983845', '#ef6324', '#ff9a27', '#ffdc65'],
  gold: ['#a95130', '#e8952b', '#ffcc53', '#fff3a3'],
  cream: ['#8c6270', '#deb18a', '#ffebbc', '#fffee4'],
  shell: ['#564252', '#af746a', '#e4b593', '#ffe9bf'],
  steel: ['#201f34', '#3e3c56', '#67677c', '#a4a5ad'],
  glass: ['#111828', '#192339', '#25374b', '#415667'],
  red: ['#7e233c', '#c63436', '#fa5441', '#ff9870'],
  silk: ['#d43837', '#ee4130', '#ff6341', '#ff9870'],
  leaf: ['#176059', '#29a564', '#8ad449', '#d2f46c'],
  teal: ['#164556', '#237075', '#46bab1', '#91eacc'],
  blue: ['#263452', '#346188', '#64a5c1', '#b7e4df'],
  timber: ['#572944', '#9d4843', '#cf7044', '#ffc073'],
  neon: ['#57ecf1', '#57ecf1', '#91ffff', '#dcfff8'],
  spark: ['#ffab39', '#ffce50', '#ffef84', '#ffffdb'],
}
function group(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group()
  node.position.set(x, y, z)
  parent.add(node)
  return node
}
function shape(parent, geo, material, x, y, z) {
  const m = new THREE.MeshBasicMaterial({ color: colors[material][2] })
  m.userData.ramp = colors[material]
  const node = new THREE.Mesh(geo, m)
  node.position.set(x, y, z)
  parent.add(node)
  return node
}
function box(p, m, x, y, z, w, h, d, r = 0) {
  return shape(p, r ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), m, x, y, z)
}
function ball(p, m, x, y, z, w, h, d) {
  const node = shape(p, new THREE.SphereGeometry(1, 20, 14), m, x, y, z)
  node.scale.set(w / 2, h / 2, d / 2)
  return node
}
function disk(p, m, x, y, z, r, h, axis = 'y') {
  const node = shape(p, new THREE.CylinderGeometry(r, r, h, 24), m, x, y, z)
  if (axis === 'x') node.rotation.z = Math.PI / 2
  if (axis === 'z') node.rotation.x = Math.PI / 2
  return node
}
function sprout() {
  const root = new THREE.Group()
  const torso = group(root, 0, 19, 0)
  box(torso, 'steel', 0, -1, 0, 20, 17, 14, 3)
  box(torso, 'cream', 0, -1, 1, 21, 13, 15, 3)
  box(torso, 'orange', 0, -7, 0, 20, 4, 15, 1.5)
  box(torso, 'steel', 0, -1, 8, 11, 6, 3, 1.4)
  box(torso, 'neon', -1.9, -0.8, 9.6, 4.3, 2.5, 1)
  box(torso, 'gold', 2.6, -0.8, 9.6, 1.6, 2.5, 1)
  box(torso, 'teal', 0, 0.3, -10, 19, 16, 9, 2.5)
  box(torso, 'steel', 0, 0.7, -11, 20, 3, 9)
  box(torso, 'red', 0, 6, 1, 25, 6, 19, 2)
  box(torso, 'red', 9, 6, -9, 9, 6, 8, 2)
  const tails = []
  for (let i = 0; i < 2; i++) {
    const scarf = group(torso, 9, 6, -9)
    box(scarf, 'silk', 0, 0, -9, 3.5, 4.6, 20, 1)
    box(scarf, 'gold', 0, 0, -16, 4.3, 4.9, 2.1)
    scarf.rotation.y = -0.66 + i * 0.34
    tails.push(scarf)
  }
  const head = group(torso, 0, 18.5, 0)
  box(head, 'orange', 0, 0, 0, 34, 22, 22, 5)
  box(head, 'timber', 0, -1, 8.6, 30, 17, 8, 3.9)
  box(head, 'glass', 0, -1, 9.6, 28, 15, 8.4, 4.1)
  for (const side of [-1, 1]) {
    box(head, 'neon', side * 5.75, -1, 13.91, 3.05, 6.05, 0.58, 0.2)
    disk(head, 'steel', side * 16.7, -0.5, -1, 6.8, 4, 'x')
    disk(head, 'cream', side * 18.9, -0.5, -1, 5.2, 3.4, 'x')
    disk(head, 'orange', side * 20.6, -0.5, -1, 2.9, 1.9, 'x')
  }
  disk(head, 'steel', 0, 11.2, -1, 4, 2.8)
  box(head, 'leaf', 0, 15.6, -1, 2.5, 7, 2.6, 0.6)
  ball(head, 'leaf', 5.3, 20, -1, 14.4, 6.3, 6.4).rotation.z = 0.58
  ball(head, 'leaf', -4.8, 19, -1, 12, 5.6, 6.3).rotation.z = -0.38
  const joints = []
  for (const s of [-1, 1]) {
    const leg = group(root, s * 6.5, 12.5, 0)
    box(leg, 'steel', 0, -4, 0, 7.5, 10, 9, 2)
    const shoe = group(leg, 0, -8.5, 1.2)
    box(shoe, 'steel', 0, -2, 1, 11, 3.8, 15, 1.5)
    box(shoe, 'orange', 0, 0.5, 1, 11, 6.3, 15, 2.5)
    box(shoe, 'gold', 0, 0.9, 6.5, 11, 3, 3, 1)
    const arm = group(torso, s * 13.6, 1, 0)
    box(arm, 'steel', 0, -4, 0, 6.8, 11, 7, 1.5)
    box(arm, 'orange', 0, 0, 0, 9.5, 8.5, 11, 3)
    box(arm, 'cream', 0, -7, 1, 8.5, 6.3, 9, 1.8)
    box(arm, 'steel', 0, -10.3, 1.8, 7, 5.4, 7, 2)
    arm.rotation.z = s * 0.28
    joints.push({ s, leg, arm, shoe })
  }
  const animate = (t) => {
    // The head has no deformation. Its movement comes from its parent.
    torso.position.y = 19 + 1.18 * Math.cos(2 * t + 0.25)
    torso.position.x = 0.74 * Math.sin(t)
    for (const { s, leg, shoe, arm } of joints) {
      const stride = s * Math.sin(t)
      leg.rotation.x = -0.78 * stride
      leg.position.y = 12.5 + Math.max(0, s * Math.cos(t)) * 2.6 - 1.7 * stride ** 2
      shoe.rotation.x = 0.7 * stride + 0.21 * Math.max(0, s * Math.cos(t))
      arm.rotation.x = 0.82 * stride - 0.12
    }
    tails.forEach((n, i) => (n.rotation.x = 0.05 - 0.46 * i + 0.14 * Math.sin(2 * t - i)))
  }
  return { root, animate, yaw: 0.61, pitch: 0.15, center: 29.6, extent: 75 }
}

function airship() {
  const root = new THREE.Group()
  const hull = group(root, 0, 1, 0)
  // A continuous striped ellipsoid with contrasting end caps.
  for (let i = 0; i < 9; i++) {
    const geo = new THREE.SphereGeometry(1, 24, 4, 0, 2 * Math.PI, (i * Math.PI) / 9, Math.PI / 9)
    const strip = shape(hull, geo, i === 8 || i === 0 ? 'gold' : i % 2 ? 'red' : 'cream', 0, 7, 0)
    strip.scale.set(15, 25, 15)
    strip.rotation.z = -Math.PI / 2
  }
  box(hull, 'red', -21, 14, 0, 11, 10, 3, 1).rotation.z = -0.29
  box(hull, 'red', -21, 7, 0, 12, 2, 20, 1)
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      box(hull, 'timber', i * 9, -8, j * 4, 1.6, 15, 1.8).rotation.z = -i * 0.22
    }
    box(hull, 'steel', 0, -17, i * 5.5, 24, 3, 1.4)
    for (let j = -1; j <= 1; j++) disk(hull, 'neon', j * 6, -16.5, i * 5.9, 1.45, 1, 'z')
  }
  box(hull, 'timber', 0, -17, 0, 25, 10, 11, 3)
  box(hull, 'gold', 0, -12, 0, 27, 2, 12, 1)
  box(hull, 'teal', 0, -21, 0, 20, 4, 10, 1.5)
  box(hull, 'teal', -14, -16, 0, 6, 7, 9, 1.5)
  disk(hull, 'gold', -18, -16, 0, 2.6, 6, 'x')
  const rotor = group(hull, -19, -16, 0)
  for (const i of [-1, 1]) ball(rotor, 'orange', 0, i * 5, 0, 2.2, 9, 3.5)
  return {
    root,
    animate: (t) => {
      hull.position.y = 1 + 2.4 * Math.sin(t)
      hull.position.x = 2.3 * Math.cos(t)
      rotor.rotation.x = 3 * t
    },
    yaw: -0.42,
    pitch: 0.21,
    center: 0,
    extent: 65,
  }
}

export function demoScene(model, action, frames) {
  if (model === 'morph') return mushroomClip({ ball, disk }, action === 'squash' ? frames : 0)
  return model === 'airship' ? airship() : sprout()
}
