// Converts the selected CC0 source files to self-contained GLBs. Unused
// animation, mesh and accessor data is dropped; no retargeting at runtime.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { Euler, Quaternion } from 'three'
import { unzipSync } from 'fflate'
import { appendMotions } from './motions.js'
import { catalog, library, sourceDir } from './paths.js'

const digest = (data) => createHash('sha256').update(data).digest('hex')

function unpack(bytes) {
  if (bytes.toString('ascii', 0, 4) === 'glTF') {
    const end = 20 + bytes.readUInt32LE(12)
    return [JSON.parse(bytes.subarray(20, end)), bytes.subarray(end + 8)]
  }
  const j = JSON.parse(bytes)
  if (j.buffers.length !== 1 || !j.buffers[0].uri.startsWith('data:')) throw Error('Expected embedded glTF')
  return [j, Buffer.from(j.buffers[0].uri.split(',')[1], 'base64')]
}

function scalar(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function pad(data, value = 0) {
  return Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, value)])
}
function compact(j, bin) {
  const accessors = new Map(),
    views = new Map(),
    chunks = []
  let offset = 0
  function remapView(obj) {
    const index = obj.bufferView
    if (index === undefined) return
    if (!views.has(index)) {
      const v = j.bufferViews[index],
        start = v.byteOffset || 0
      const data = pad(bin.subarray(start, start + v.byteLength))
      views.set(index, { ...v, byteOffset: offset })
      chunks.push(data)
      offset += data.length
    }
    obj.bufferView = Array.from(views.keys()).indexOf(index)
  }
  function remap(obj, key) {
    const index = obj[key]
    if (index === undefined) return
    if (!accessors.has(index)) {
      const a = j.accessors[index]
      if (a.sparse) throw Error('Unsupported source accessor')
      remapView(a)
      accessors.set(index, { index: accessors.size, accessor: a })
    }
    obj[key] = accessors.get(index).index
  }
  const used = new Set(j.nodes.map((n) => n.mesh).filter((i) => i !== undefined))
  const meshes = [...used]
  for (const n of j.nodes) if (n.mesh !== undefined) n.mesh = meshes.indexOf(n.mesh)
  j.meshes = meshes.map((i) => j.meshes[i])
  for (const m of j.meshes)
    for (const p of m.primitives) {
      remap(p, 'indices')
      for (const a of [p.attributes, ...(p.targets ?? [])]) for (const k of Object.keys(a)) remap(a, k)
    }
  for (const a of j.animations)
    for (const s of a.samplers) {
      remap(s, 'input')
      remap(s, 'output')
    }
  for (const s of j.skins ?? []) remap(s, 'inverseBindMatrices')
  for (const img of j.images ?? []) remapView(img)
  j.accessors = [...accessors.values()].map((v) => v.accessor)
  j.bufferViews = [...views.values()]
  j.buffers = [{ byteLength: offset }]
  const json = pad(Buffer.from(JSON.stringify(j)), 32)
  return Buffer.concat([
    Buffer.from('glTF'),
    scalar(2),
    scalar(28 + json.length + offset),
    scalar(json.length),
    Buffer.from('JSON'),
    json,
    scalar(offset),
    scalar(0x004e4942),
    ...chunks,
  ])
}

// Controlled proportions use the same articulated mesh and motion data.
// The y span of its separate head mesh includes hair, measured in bind pose.
function proportion(j, bin, target) {
  const head = j.nodes.find((n) => n.name.endsWith('_Head')).mesh
  const points = (m) =>
    [...new Set(m.primitives.map((p) => p.attributes.POSITION))].map((i) => j.accessors[i])
  const group = points(j.meshes[head])
  const floor = Math.min(...j.meshes.flatMap(points).map((a) => a.min[1]))
  const base = Math.min(...group.map((a) => a.min[1])),
    top = Math.max(...group.map((a) => a.max[1]))
  const ratio = (top - floor) / (top - base)
  if (!target) return +ratio.toFixed(2)
  const scale = (base - floor) / ((target - 1) * (top - base))
  for (const a of group) {
    const view = j.bufferViews[a.bufferView]
    const first = (view.byteOffset || 0) + (a.byteOffset || 0)
    for (let axis = 0; axis < 3; axis++) {
      const origin = axis === 1 ? base : 0
      const change = (v) => origin + scale * (v - origin)
      for (let k = 0; k < a.count; k++) {
        const index = first + k * (view.byteStride || 12) + 4 * axis
        bin.writeFloatLE(change(bin.readFloatLE(index)), index)
      }
      for (const range of [a.min, a.max]) range[axis] = change(range[axis])
    }
  }
  return target
}

// Original local flight clips. Distances scale with the airframe.
// Each trajectory returns to its initial pose. Roll keys stay continuous.
function flight(j, bytes, variant, actions) {
  const a = j.accessors[j.meshes[0].primitives[0].attributes.POSITION]
  const span = Math.max(...a.max.map((x, i) => x - a.min[i]))
  const bank = [0.38, 0.53, 0.31, 0.58, 0.29, 0.48][variant]
  let bin = pad(bytes)
  function append(data, type, count, bounds = {}) {
    const b = Buffer.from(new Float32Array(data).buffer)
    const bufferView = j.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: b.length }) - 1
    bin = Buffer.concat([bin, b])
    return j.accessors.push({ componentType: 5126, count, type, bufferView, ...bounds }) - 1
  }
  j.animations = actions.map((name, i) => {
    const duration = [2.4, 1.6, 1.05, 2.2, 1.35, 1.8][i] * (1 + 0.04 * variant)
    const times = [],
      positions = [],
      rotations = []
    for (let k = 0; k <= 32; k++) {
      const t = k / 32,
        theta = 2 * Math.PI * t,
        s = Math.sin(theta),
        b = (1 - Math.cos(theta)) / 2
      const [x, y, z, pitch, yaw, roll] = [
        [0, 0.04 * s, 0, 0.038 * s, 0, 0.035 * Math.sin(2 * theta)],
        [0.026 * s, 0.015 * Math.sin(2 * theta), 0.045 * b, 0.045, 0.055 * s, -0.07 * s],
        [0, 0.029 * b, 0.22 * b ** 3, -0.12 * Math.sin(2 * theta) * b, 0, 0],
        [0.105 * s, 0.03 * b, 0, 0, 0.32 * s, -bank * s],
        [-0.16 * b, 0.07 * s, 0, -0.1 * s, 0.09 * b, bank * 1.55 * s],
        [0, 0.043 * b, 0, 0, 0, theta - 0.35 * s],
      ][i]
      times.push(duration * t)
      positions.push(x * span, y * span, z * span)
      rotations.push(...new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ')).toArray())
    }
    const input = append(times, 'SCALAR', 33, { min: [0], max: [Math.fround(duration)] })
    const samplers = [append(positions, 'VEC3', 33), append(rotations, 'VEC4', 33)].map((output) => ({
      input,
      output,
    }))
    return {
      name,
      samplers,
      channels: ['translation', 'rotation'].map((path, sampler) => ({ sampler, target: { node: 0, path } })),
    }
  })
  return bin
}

function verified({ relative, sourceHash }) {
  const bytes = fs.readFileSync(sourceDir + '/' + relative)
  if (digest(bytes) !== sourceHash) throw Error('Source hash mismatch: ' + relative)
  return bytes
}

const archives = new Map()
function addPack(j, raw, pack) {
  if (!archives.has(pack)) {
    const wanted = new Set(pack.sets.map((s) => s.file))
    const files = unzipSync(verified(pack), {
      filter: (f) => wanted.has(f.name) && f.originalSize <= 24 * 1024 * 1024,
    })
    archives.set(pack, files)
  }
  let bin = pad(raw)
  for (const { file, actions } of pack.sets) {
    const data = archives.get(pack)[file]
    if (!data) throw Error('Missing motion file: ' + file)
    const [source, bytes] = unpack(Buffer.from(data))
    appendMotions(j, source, actions, bin.length)
    bin = Buffer.concat([bin, pad(bytes)])
  }
  return bin
}

// sources.json is a read-only recipe. Never rewrite its hashes while importing.
fs.mkdirSync(library, { recursive: true })
for (const entry of catalog) {
  const { relative, hash, id, sourceId, pack, actions, ratio, flightVariant, motionPack } = entry
  const [j, raw] = unpack(verified(entry))
  if (ratio && id !== sourceId) proportion(j, raw, ratio)
  let bin = pack === 'shipsGL' ? flight(j, raw, flightVariant, actions) : raw
  if (motionPack) bin = addPack(j, bin, motionPack)
  const available = j.animations
  j.animations = actions.map((key) => {
    const a = available.find((x) => x.name === key)
    if (!a) throw Error(id + ' missing ' + key)
    return a
  })
  const prefix = relative.split('.')[0].split('_')[0] + '_'
  for (const n of j.nodes) {
    if (n.mesh === undefined || n.skin !== undefined) continue
    if ((pack === 'adventurers' && !n.name.startsWith(prefix)) || pack === 'womGL') delete n.mesh
    if (n.name === 'Barbarian_Round_Shield') delete n.mesh
  }
  const file = compact(j, bin)
  if (digest(file) !== hash) throw Error('Prepared GLB hash mismatch: ' + id)
  fs.writeFileSync(library + id + '.glb', file)
}
console.log('Prepared', catalog.length, 'GLBs')
