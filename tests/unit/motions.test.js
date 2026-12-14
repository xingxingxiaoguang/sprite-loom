import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendMotions } from '../../scripts/library/motions.js'
import { describeClip } from '../../scripts/library/presets.js'

function rigs() {
  const source = {
    nodes: [
      { name: 'rig', children: [1] },
      { name: 'torso', children: [2] },
      { name: 'arm', translation: [1, 0, 0] },
    ],
    skins: [{ joints: [1, 2] }],
    bufferViews: [{ buffer: 0, byteLength: 8 }, { buffer: 0, byteOffset: 8, byteLength: 32 }],
    accessors: [{ bufferView: 0 }, { bufferView: 1 }],
    animations: [{
      name: 'Waving',
      samplers: [{ input: 0, output: 1 }],
      channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }],
    }],
  }
  const target = {
    nodes: [
      { name: 'arm', translation: [1, 0, 0], rotation: [0, 0, 0, -1] },
      { name: 'control' },
      { name: 'torso', children: [0, 1] },
      { name: 'character', children: [2] },
    ],
    skins: [{ joints: [0, 1, 2] }],
    bufferViews: [{}],
    accessors: [{}, {}, {}],
    animations: [{ name: 'Idle' }],
  }
  return { source, target }
}

test('same-rig import maps joints, sampler indices, accessors and offsets without changing the donor', () => {
  const { source, target } = rigs()
  appendMotions(target, source, ['Waving'], 72)
  assert.deepEqual(source, rigs().source)
  assert.deepEqual(target.animations.map((a) => a.name), ['Idle', 'Waving'])
  assert.deepEqual(target.animations[1].channels[0].target, { node: 0, path: 'rotation' })
  assert.deepEqual(target.animations[1].samplers[0], { input: 3, output: 4 })
  assert.deepEqual(target.accessors.slice(3).map((a) => a.bufferView), [1, 2])
  assert.deepEqual(target.bufferViews.slice(1).map((v) => v.byteOffset), [72, 80])
})

test('shared animations reject incompatible joints and ambiguous clips', () => {
  for (const [change, error] of [
    [({ target }) => { target.nodes[0].translation[0] = 2 }, /Rest pose/],
    [({ target }) => { target.nodes[2].children = [1] }, /Parent/],
    [({ target }) => { target.nodes[1].name = 'arm' }, /ambiguous joint/],
    [({ target }) => { target.nodes[0].name = 'hand' }, /Missing joint/],
    [({ source }) => { source.animations[0].channels[0].target.node = 0 }, /non-joint/],
    [({ target }) => { target.animations.push({ name: 'Waving' }) }, /ambiguous motion/],
    [({ source }) => { source.animations = [] }, /Missing or ambiguous motion/],
  ]) {
    const pair = rigs()
    change(pair)
    assert.throws(() => appendMotions(pair.target, pair.source, ['Waving'], 72), error)
  }
})

test('metadata separates transitions from loops and preserves category-specific roll behavior', () => {
  const clip = (name, kind = '人形') => describeClip({ kind }, name, 1)
  assert.equal(clip('Sit_Floor_Down').loop, false)
  assert.equal(clip('Sit_Floor_Idle').loop, true)
  assert.equal(clip('Fishing_Cast').loop, false)
  assert.equal(clip('Fishing_Idle').tag, '劳动')
  assert.equal(clip('Swim_Fwd_Loop').tag, '特殊移动')
  assert.equal(clip('Roll').loop, false)
  assert.equal(clip('Roll', '飞船').loop, true)
  assert.equal(clip('Roll', '飞船').tag, '飞行')
})
