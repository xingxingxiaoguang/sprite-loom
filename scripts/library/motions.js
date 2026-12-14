import { Matrix4, Quaternion, Vector3 } from 'three'

function rest(node) {
  if (node.matrix) return new Matrix4().fromArray(node.matrix)
  return new Matrix4().compose(
    new Vector3(...(node.translation ?? [0, 0, 0])),
    new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
    new Vector3(...(node.scale ?? [1, 1, 1])),
  )
}

function sameRest(a, b) {
  const matrix = rest(b)
  return rest(a).elements.every((v, i) => Math.abs(v - matrix.elements[i]) < 1e-4)
}

function skeleton(model) {
  if (model.skins?.length !== 1) throw Error('Expected one skin for shared animation')
  const joints = new Map()
  const parents = new Map()
  model.nodes.forEach((node, i) => {
    for (const child of node.children ?? []) parents.set(child, i)
  })
  for (const i of model.skins[0].joints) {
    const name = model.nodes[i].name
    if (!name || joints.has(name)) throw Error('Missing or ambiguous joint name: ' + name)
    joints.set(name, i)
  }
  return { joints, parents }
}

// The same rig can have different node indices and extra control bones.
// Only the unanimated scene wrapper above the root may have a different name.
function bind(source, target) {
  const from = skeleton(source)
  const to = skeleton(target)
  const mapped = new Map()
  for (const [name, i] of from.joints) {
    const dest = to.joints.get(name)
    if (dest === undefined) throw Error('Missing joint: ' + name)
    if (!sameRest(source.nodes[i], target.nodes[dest])) throw Error('Rest pose mismatch: ' + name)
    mapped.set(i, dest)
  }
  for (const [i, dest] of mapped) {
    const a = from.parents.get(i)
    const b = to.parents.get(dest)
    if (a === undefined && b === undefined) continue
    if (mapped.has(a) && mapped.get(a) === b) continue
    const wrappers =
      a !== undefined && b !== undefined && !mapped.has(a) && !from.parents.has(a) && !to.parents.has(b)
    if (wrappers && sameRest(source.nodes[a], target.nodes[b])) continue
    throw Error('Parent mismatch: ' + source.nodes[i].name)
  }
  return (index) => {
    if (!mapped.has(index)) throw Error('Animation targets a non-joint node: ' + index)
    return mapped.get(index)
  }
}

// Append data in the original glTF index spaces. The normal compact() pass
// subsequently copies only referenced keyframes, never the donor mannequin.
export function appendMotions(target, source, actions, byteOffset) {
  const joint = bind(source, target)
  const viewOffset = target.bufferViews.length
  const accessorOffset = target.accessors.length
  for (const view of source.bufferViews)
    target.bufferViews.push({ ...view, byteOffset: byteOffset + (view.byteOffset ?? 0) })
  for (const accessor of source.accessors)
    target.accessors.push({ ...accessor, bufferView: viewOffset + accessor.bufferView })
  for (const name of actions) {
    const clips = source.animations.filter((a) => a.name === name)
    if (clips.length !== 1 || target.animations.some((a) => a.name === name))
      throw Error('Missing or ambiguous motion: ' + name)
    const clip = clips[0]
    target.animations.push({
      name,
      samplers: clip.samplers.map((s) => ({
        ...s,
        input: accessorOffset + s.input,
        output: accessorOffset + s.output,
      })),
      channels: clip.channels.map((c) => ({
        ...c,
        target: { ...c.target, node: joint(c.target.node) },
      })),
    })
  }
}
