import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bindDetails } from '../../src/inputs/details.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { observeDetails } from '../../src/pipeline/render/details.js'
import { applyLayout, planLayout } from '../../src/pipeline/render/layout.js'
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
    let observation
    const stable = pass.raster(true, ({ automatic, layout }) => {
      observation = { automatic, layout }
    })
    return { raw, stable, ...observation }
  }
  const scan = render('scan')
  const dots = scan.stable.details.suggestions
  assert.equal(dots.length, 2)
  assert.notEqual(dots[0].pin.detail, dots[1].pin.detail)
  const { raw, stable, automatic, layout } = render({ sourceHash: 'test', pins: [dots[0].pin] })
  assert.deepEqual(automatic.color, scan.stable.color)
  assert.deepEqual([...layout.sources.keys()], [dots[0].pin.detail])
  const weak = applyLayout(automatic.color, layout, [{ ...dots[0].pin, weight: 1 }])
  assert.equal(weak.color, automatic.color)
  assert.deepEqual(weak.details.status, ['weight'])
  assert.deepEqual(applyLayout(automatic.color, layout, [dots[0].pin]).color, stable.color)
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
    depth: new Float64Array(n * n * d * d).fill(0.5),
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
      owner: new Uint16Array(4).fill(1),
      color: new Uint32Array(4).fill(0xffffffff),
      cover: new Float32Array(4).fill(1),
    }
    const collect = observeDetails(
      n,
      4,
      [0, 1],
      pins.map((p) => p.detail),
    )
    const frame = collect(sample, base, null, {}, dense)
    return applyLayout(sample.color, frame, pins).details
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

test('one observation survives scratch reuse and supports independent layout choices', () => {
  const grid = (d) => ({
    faces: new Uint32Array(9 * d * d).fill(1),
    depth: new Float64Array(9 * d * d).fill(0.25),
    rgba: new Uint32Array(9 * d * d).fill(0xffffffff),
    tags: Array(9 * d * d).fill('cloth'),
  })
  const base = grid(4),
    dense = grid(8)
  const sample = {
    face: new Uint32Array(9).fill(1),
    owner: new Uint16Array(9).fill(1),
    color: new Uint32Array(9).fill(0xffffffff),
    cover: new Float32Array(9).fill(1),
  }
  const pin = { detail: 'button', over: ['cloth'], weight: 4 }
  const collect = observeDetails(3, 4, [0, 1, 2], ['button'], [0, 1])
  // A small feature straddles two cells. The weaker cell is on the sleeve.
  for (let y = 0; y < 8; y++) dense.tags.fill('sleeve', y * 24 + 8, y * 24 + 16)
  for (let y = 0; y < 4; y++)
    for (let x = 4; x < 10; x++) {
      const i = y * 24 + x
      dense.tags[i] = 'button'
      dense.faces[i] = 2
      dense.depth[i] = y === 0 ? 0.8 : 0.75
      dense.rgba[i] = 0xff102030
    }
  for (let y = 0; y < 4; y++) base.tags.fill('sleeve', y * 12 + 4, y * 12 + 8)
  const frame = collect(sample, base, null, {}, dense)
  const saved = structuredClone(frame)
  const { cells } = frame.sources.get('button')
  assert.deepEqual(
    cells.map((c) => [c.q, c.hits, c.receiver, c.owner, c.receiverOwner]),
    [
      [0, 16, ['cloth'], 2, 1],
      [1, 8, ['sleeve'], 2, 1],
    ],
  )
  assert.deepEqual(cells[0].depth, [0.75, 0.8])
  dense.faces[4] = 1
  const mixed = collect(sample, base, null, {}, dense)
  assert.equal(mixed.sources.get('button').cells[0].owner, null)
  dense.faces.fill(0)
  dense.tags.fill('elsewhere')
  dense.depth.fill(0)
  dense.rgba.fill(0)
  base.tags.fill('other')
  const hidden = collect(sample, base, null, {}, dense)
  const original = sample.color.slice()
  assert.deepEqual(planLayout(hidden, [pin]).status, ['unseen'])
  assert.deepEqual(planLayout(frame, [{ ...pin, weight: 3 }]).status, ['weight'])
  assert.deepEqual(planLayout(frame, [{ ...pin, over: ['other'] }]).status, ['blocked'])
  const a = applyLayout(sample.color, frame, [pin])
  const b = applyLayout(sample.color, frame, [{ ...pin, over: ['sleeve'], weight: 8 }])
  assert.equal(a.details.edits[0].x, 0)
  assert.equal(b.details.edits[0].x, 1)
  assert.equal(a.color[0], 0xff102030)
  assert.equal(b.color[0], original[0])
  assert.equal(b.color[1], 0xff102030)
  assert.deepEqual(sample.color, original)
  assert.deepEqual(frame, saved)
  assert.throws(() => planLayout(frame, [{ ...pin, detail: 'missing' }]), /未采集/)
  assert.throws(() => planLayout(frame, [{ ...pin, over: undefined }]), /允许来源/)
  assert.throws(() => applyLayout(a.color, frame, [pin]), /原色/)
})
