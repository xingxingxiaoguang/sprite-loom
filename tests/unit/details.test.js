import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bindDetails } from '../../src/inputs/details.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { detailPass } from '../../src/pipeline/render/details.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { exportAnimated } from '../fixtures/skin-fixture.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'

// A single GLB mesh. Two tiny dots and a brow use the same material.
// One shutter hides the left dot, then both, then neither. All quads
// use split vertices, so pure index adjacency would split each in two.
async function actor() {
  const quad = (x, y, z, w, h) => new T.PlaneGeometry(w, h).translate(x, y, z).toNonIndexed()
  const tiny = (x, y) => quad(x, y, 0.1, 0.4, 0.4)
  const marks = mergeGeometries([tiny(-1.5, 0.5), tiny(1.5, 0.5), tiny(1.5, 2.5)])
  const geometry = mergeGeometries([quad(0, 0, 0, 8, 8), marks], true)
  const solid = (color) => new T.MeshStandardMaterial({ color })
  const mesh = new T.Mesh(geometry, [solid(0xf1d6ad), solid(0x2d211b)])
  const lid = new T.Mesh(quad(0, 0.5, 0.2, 4, 1), solid(0xd2b28a))
  lid.name = 'Shutter'
  mesh.add(lid)
  const track = new T.VectorKeyframeTrack(
    'Shutter.position',
    [0, 1, 2, 3],
    [0, 3, 0, -2, 0, 0, 0, 0, 0, 0, 3, 0],
  )
  return exportAnimated(mesh, [new T.AnimationClip('blink', 3, [track])])
}

test('one source selection rescues both visible dots but never the brow or a hidden dot', async (t) => {
  const { dir, run, detach, revise } = projectRun(t)
  writeFileSync(join(dir, 'actor.glb'), new Uint8Array(await actor()))
  const { sourceHash } = run(['actor.glb'], undefined, 0, 'inspect')
  const direction = { id: 'front', yaw: 0, pitch: 0 }
  const project = {
    source: 'actor.glb',
    direction,
    size: 32,
    framing: { sourceHash, offset: [0, 0, 0], extent: 32, size: 32, yaw: 0, pitch: 0 },
    actions: [{ id: 'blink', clip: 'blink', loop: false, includeEnd: true, frames: 4 }],
  }
  run(['-', 'plain'], project)
  const scan = run(['-', 'scan'], { ...project, details: 'scan' })
  assert.deepEqual(readActionSet(detach('scan')).manifest, readActionSet(detach('plain')).manifest)
  const { suggestions } = scan.details[0]
  assert.equal(suggestions.length, 3)
  const pins = suggestions.filter((s) => s.y === 15).map((s) => s.pin)
  assert.equal(pins.length, 2)
  assert.deepEqual(
    pins.map((p) => p.weight),
    [4, 4],
  )
  const details = { sourceHash, pins }
  const weak = { ...details, pins: pins.map((p) => ({ ...p, weight: 3 })) }
  assert.deepEqual(
    revise('scan', { type: 'details', details: weak }, 'weak').details[0].changed,
    [0, 0, 0, 0],
  )
  const result = revise('weak', { type: 'details', details }, 'points')
  assert.deepEqual(revise('points', { type: 'undo' }, 'undo').details[0].changed, [0, 0, 0, 0])
  assert.deepEqual(revise('undo', { type: 'redo' }, 'redo').details, result.details)
  const base = readActionSet(detach('plain')),
    candidate = readActionSet(detach('points'))
  assert.deepEqual(candidate.manifest, base.manifest)
  const left = 15 * 32 + 14,
    right = 15 * 32 + 17
  for (const [t, frame] of base.action('blink').frames.entries()) {
    const before = base.pixels(frame),
      after = candidate.pixels(frame)
    const diff = []
    for (let q = 0; q < 32 * 32; q++) {
      const i = 4 * q
      if (before.readUInt32LE(i) === after.readUInt32LE(i)) continue
      assert.equal(after.readUInt32LE(i), 0xff1b212d)
      diff.push(q)
    }
    assert.deepEqual(diff, [[left, right], [right], [], [left, right]][t])
  }
  assert.deepEqual(result.details[0].changed, [2, 1, 0, 2])
  revise('points', { type: 'hold', id: 'blink', frame: 2, addUs: 12000 }, 'held')
  const held = readActionSet(detach('held'))
  for (const f of held.action('blink').frames) assert.deepEqual(held.pixels(f), candidate.pixels(f))
  for (const bad of [
    { sourceHash: 'old' },
    ...[0, 65, 1.5].map((weight) => ({ pins: [{ ...pins[0], weight }] })),
    { pins: [pins[0], pins[0]] },
    { pins: [] },
    { extra: 0 },
    { pins: [{ ...pins[0], detail: '0/1/888' }] },
    { pins: [{ ...pins[0], over: [pins[0].detail] }] },
  ])
    assert.match(run(['-'], { ...project, details: { ...details, ...bad } }, 1).error, /details/)
})

test('unlit texture islands with identical colors remain independently selectable', () => {
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const data = new Uint8Array(16 * 16 * 4).fill(255)
  for (const x of [1, 2, 13, 14]) for (const y of [5, 6]) data.set([12, 30, 40, 255], (y * 16 + x) * 4)
  const map = new T.DataTexture(data, 16, 16)
  const scene = new T.Scene()
  const mesh = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ map }))
  mesh.position.set(2, 2, 0)
  scene.add(mesh)
  const parser = { associations: new Map([[mesh, { meshes: 0, primitives: 0 }]]) }
  const render = (details) => {
    const surfaceRef = bindDetails({ scene, parser }, details, 'test')
    const cache = captureGeometry(
      {
        scene,
        pose() {
          scene.updateMatrixWorld(true)
        },
        surfaceRef,
      },
      1,
    )
    const pass = cacheRaster({ ...cache, details }, null, camera, 4, 4)
    pass.project(0)
    const raw = pass.raster(false)
    return { raw, stable: pass.raster(true) }
  }
  const scan = render('scan')
  const dots = scan.stable.details.suggestions
  assert.equal(dots.length, 2)
  assert.notEqual(dots[0].pin.detail, dots[1].pin.detail)
  const { raw, stable } = render({ sourceHash: 'test', pins: [dots[0].pin] })
  assert.deepEqual(raw, scan.raw)
  for (const k of ['owner', 'face', 'cover']) assert.deepEqual(stable[k], scan.stable[k])
  const q = dots[0].y * 4 + dots[0].x
  assert.deepEqual(
    [...stable.color],
    [...scan.stable.color].map((v, i) => (i === q ? 0xff281e0c : v)),
  )
  assert.equal(stable.details.edits[0].hits, 16)
  assert.equal(stable.details.edits[0].minimum, 4)
  assert.deepEqual(scan.raw.color, scan.stable.color)
})

test('weighted competition is order-independent and respects every backing contributor', () => {
  const n = 2
  const grid = (d) => ({
    faces: new Uint32Array(n * n * d * d).fill(1),
    rgba: new Uint32Array(n * n * d * d).fill(0xffffffff),
    tags: Array(n * n * d * d).fill('cloth'),
  })
  const dense = grid(8),
    base = grid(4)
  // Two dots land in adjacent cells with 16 samples each. The third tag
  // shares the winning white, but it was never licensed for replacement.
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      for (const k of [16 * y + x, 16 * y + 8 + x]) {
        dense.tags[k] = k % 16 < 8 ? 'a' : 'b'
        dense.rgba[k] = 0xff000000
      }
  const a = { detail: 'a', over: ['cloth'], weight: 5 },
    b = { detail: 'b', over: ['cloth'], weight: 4 }
  function render(pins) {
    const sample = {
      face: new Uint32Array(4).fill(1),
      color: new Uint32Array(4).fill(0xffffffff),
      cover: new Float32Array(4).fill(1),
    }
    return detailPass(n, 4, [0, 1], { pins })(sample, base, null, {}, dense)
  }
  assert.deepEqual(render([a, b]).status, ['changed', 'conflict'])
  assert.deepEqual(render([b, a]).edits, render([a, b]).edits)
  const passive = { ...a, weight: 1 }
  assert.deepEqual(render([passive, b]).status, ['weight', 'changed'])
  // A registered source that already contributed to the winning color
  // reserves its neighborhood, even if it cannot request a new mark.
  base.tags[0] = 'a'
  assert.deepEqual(render([b]).status, ['changed'])
  assert.deepEqual(render([passive, b]).status, ['kept', 'conflict'])
  assert.deepEqual(render([b, passive]).edits, [])
  base.tags[0] = 'button'
  assert.deepEqual(render([a, b]).status, ['blocked', 'changed'])
  assert.deepEqual(render([{ ...a, over: ['cloth', 'button'] }, b]).status, ['changed', 'conflict'])
  base.tags[0] = 'cloth'
  dense.rgba.fill(0xffffffff)
  dense.rgba.fill(0xff000000, 0, 8)
  dense.tags.fill('cloth')
  for (let i = 0; i < 8; i++) dense.tags[i] = 'a'
  assert.deepEqual(render([{ ...a, weight: 7 }]).status, ['weight'])
  assert.deepEqual(render([{ ...a, weight: 8 }]).status, ['changed'])
})
