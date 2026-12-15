import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePixels } from '../../src/pipeline/render/resolve.js'

const A = 0xff141414,
  B = 0xff282828,
  C = 0xfffafafa,
  D = 0xff3535f2

// Four A, five B, seven C. B wins 352 to 336 thanks to the nearby A.
// Repainting A in the source removes that support and gives the cell to C.
for (const density of [4, 8, 16]) {
  test('display edits keep the original 4/5/7 vote at ' + density + 'x' + density, () => {
    const solve = resolvePixels(
      1,
      4,
      { primitive: [0, 1, 1], textured: [false, density > 4] },
      [4, 7],
      [2, 3],
    )
    function grid(n, accent) {
      const rgba = Uint32Array.from({ length: n * n }, (_, i) => (i % 16 < 4 ? accent : i % 16 < 9 ? B : C))
      return {
        rgba,
        faces: rgba.map((c) => (c === B ? 2 : 1)),
        minified: [0, +(density === 16), +(density === 16)],
        bands: new Uint8Array(n * n).fill(n === density ? 2 : 1),
      }
    }
    const render = (accent, display) => solve(grid(4, accent), (_, n) => grid(n, accent), display)
    const base = render(A)
    assert.equal(base.color[0], B)
    assert.equal(render(D).color[0], C)
    for (const target of [A, B]) {
      const sources = []
      const { display, ...original } = render(A, (round, k, n) => {
        sources.push([n, round.faces[k], round.rgba[k], round.bands[k]])
        return round.rgba[k] === target ? D : round.rgba[k]
      })
      assert.deepEqual(sources, [[density, 2, B, 2]])
      assert.deepEqual(original, base)
      assert.equal(display[0], target === A ? B : D)
    }
    assert.deepEqual(render(A), base)
  })
}

test('dense occluders cannot donate an identical shade or a different band to a coarse fallback', () => {
  const solve = resolvePixels(1, 4, { primitive: [0, 1, 2, 1], textured: [false, true, true] })
  const grid = (n, face, band) => ({
    faces: new Uint32Array(n * n).fill(face),
    rgba: new Uint32Array(n * n).fill(A),
    bands: new Uint8Array(n * n).fill(band),
    minified: [0, 1, 1, 1],
  })
  const base = grid(4, 1, 2)
  base.faces[5] = 2
  base.faces[6] = 3
  const seen = []
  const result = solve(
    base,
    (_, n) => grid(n, 2, 3),
    (round, k, n) => {
      seen.push([n, k, round.faces[k], round.bands[k]])
      return B
    },
  )
  assert.deepEqual(seen, [[4, 6, 3, 2]])
  assert.equal(result.face[0], 3)
  assert.equal(result.color[0], A)
  assert.equal(result.display[0], B)
})

test('a fine winner comes from the nearest exact contributor, not the representative triangle or supporter', () => {
  const solve = resolvePixels(1, 4, { primitive: [0, 1, 1, 2], textured: [false, true, false] }, [0, 4, 8])
  const grid = {
    faces: new Uint32Array(16).fill(1),
    rgba: new Uint32Array(16).fill(A, 0, 8).fill(C, 8),
    bands: new Uint8Array(16).fill(2),
  }
  const fine = {
    faces: new Uint32Array(64).fill(2),
    rgba: new Uint32Array(64).fill(B),
    bands: new Uint8Array(64).fill(1),
  }
  fine.faces[27] = 3
  fine.rgba[28] = A
  fine.bands[35] = 3
  const seen = []
  const result = solve(
    grid,
    () => fine,
    (round, k, n) => {
      seen.push([n, k, round.faces[k], round.bands[k]])
      return D
    },
  )
  assert.deepEqual(seen, [[8, 35, 2, 3]])
  assert.equal(result.face[0], 1)
  assert.equal(result.owner[0], 1)
  assert.equal(result.color[0], B)
  assert.equal(result.display[0], D)
})

import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { bindPalette } from '../../src/inputs/palette.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'

function scenePass(scene, size, materials, entries, pose = () => {}) {
  const camera = new T.OrthographicCamera(0, size, size, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const slots = new Map(materials.map((m, i) => [i, new Set([m])]))
  const bindings = bindPalette(slots, entries && { sourceHash: 'test', entries }, 'test')
  const cache = captureGeometry(
    {
      scene,
      bindings,
      pose(t) {
        pose(Math.round(t * 3))
        scene.updateMatrixWorld(true)
      },
    },
    3,
  )
  const pass = cacheRaster(cache, null, camera, size, 4)
  return (t, aligned = true) => {
    pass.project(t)
    return pass.raster(aligned)
  }
}

test('equal materials can merge, split and pass behind one another without leaking paint', () => {
  const scene = new T.Scene()
  const mats = [0, 1].map(() => new T.MeshBasicMaterial({ color: 0x141414 }))
  const back = new T.Mesh(new T.PlaneGeometry(2, 2), mats[0])
  const front = new T.Mesh(new T.PlaneGeometry(1, 2), mats[1])
  scene.add(back, front)
  back.position.set(1, 1, 0)
  const render = (entries) =>
    scenePass(scene, 2, mats, entries, (t) => {
      front.position.set(0.5, 1, t === 1 ? -1 : 1)
    })
  const original = render()
  const left = { material: 1, color: '#282828' }
  const right = { material: 0, color: '#fafafa' }
  const merged = render([left, { ...right, color: left.color }])
  const split = render([right, left])
  const only = render([left])
  for (const t of [0, 1, 2]) {
    const base = original(t)
    assert.deepEqual([...base.color], [A, A, A, A])
    assert.deepEqual(only(t, false), base)
    const { display, ...rest } = only(t)
    assert.deepEqual(rest, base)
    assert.deepEqual([...display], t === 1 ? [A, A, A, A] : [B, A, B, A])
    assert.deepEqual([...merged(t).display], [B, B, B, B])
    assert.deepEqual([...split(t).display], t === 1 ? [C, C, C, C] : [B, C, B, C])
  }
})

function card(colors, size) {
  const scene = new T.Scene()
  const map = new T.DataTexture(new Uint8Array(colors.flatMap((c) => [c, c, c, 255])), colors.length, 1)
  const material = new T.MeshBasicMaterial({ map })
  const mesh = new T.Mesh(new T.PlaneGeometry(size, size), material)
  mesh.position.set(size / 2, size / 2, 0)
  scene.add(mesh)
  return (entries) =>
    scenePass(scene, size, [material], entries, (t) => {
      const normal = mesh.geometry.attributes.normal
      for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, t === 1 ? 1 : 0, t === 1 ? 0 : 1)
    })
}

test('a one-frame lighting change uses the original texel and the winner’s actual light band', () => {
  const render = card([20, 40], 2)
  const base = render()
  const changed = render([{ material: 0, texel: '#141414', color: '#285078' }])
  const sequence = []
  for (const t of [0, 1, 2]) {
    const { display, ...original } = changed(t)
    assert.deepEqual(original, base(t))
    const rgb = new T.Color(0x285078).multiplyScalar(t === 1 ? 1.45 : 1).getHex()
    const packed = (0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >>> 16)) >>> 0
    assert.equal(display[0], packed)
    assert.equal(display[1], original.color[1])
    sequence.push(display[0])
  }
  assert.notEqual(sequence[0], sequence[1])
  assert.equal(sequence[0], sequence[2])
})

test('two distinct texels clipped to the same highlight cannot silently select a palette group', () => {
  const render = card([240, 250], 1)
  const base = render()
  assert.equal(base(1).color[0], 0xffffffff)
  const changed = render([{ material: 0, texel: '#f0f0f0', color: '#285078' }])
  assert.throws(() => changed(1), /配色来源.*冲突/)
})

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { skinFixture } from '../fixtures/skin-fixture.js'
import { projectRun } from '../fixtures/project-run.js'
import { readActionSet } from '../fixtures/read-action-set.js'

test('a palette revision reaches refits and candidates and cannot reuse an obsolete decision', async (t) => {
  const { dir, run, revise, detach } = projectRun(t)
  const source = 'actor.glb'
  writeFileSync(join(dir, source), new Uint8Array(await skinFixture({ pulse: true })))
  const job = { source, actions: [{ id: 'bend', clip: 0, loop: true }] }
  const original = run(['-', 'auto'], job)
  assert.deepEqual(
    original.materials.map((m) => [m.material, m.color]),
    [[0, '#44c4aa']],
  )
  const entries = [{ material: 0, color: '#f00000' }]
  const edit = { type: 'palette', entries }
  const preview = revise('auto', edit)
  assert.deepEqual(preview.recomputed, [])
  assert.deepEqual(
    preview.affected.map((a) => a.reason),
    ['palette'],
  )
  const red = revise('auto', edit, 'red')
  assert.notEqual(red.reviews[0].signature, original.reviews[0].signature)
  const choose = { type: 'choice', id: 'bend', event: 1, choice: 'base' }
  revise('red', choose, 'base')
  const stale = revise('base', { type: 'palette', entries: [] }, 'bad', 1)
  assert.match(stale.error, /复核/)
  assert.equal(existsSync(join(dir, 'bad')), false)
  const paths = ['auto', 'red', 'base'].map((name) => readActionSet(detach(name)))
  for (const other of paths.slice(1)) {
    assert.deepEqual(other.manifest, paths[0].manifest)
    for (const [i, frame] of other.action('bend').frames.entries()) {
      const data = other.pixels(frame)
      const before = paths[0].pixels(frame)
      for (let k = 0; k < data.length; k += 4) {
        if (other === paths[1]) assert.equal(data[k + 3], before[k + 3])
        if (data[k + 3]) assert.ok(data[k] && !data[k + 1] && !data[k + 2], 'unexpected paint at ' + i)
      }
    }
  }
  revise('red', { type: 'undo' }, 'undo')
  revise('undo', { type: 'redo' }, 'redo')
  revise('red', { type: 'palette', entries: [] }, 'reset')
  const bytes = (name) => readFileSync(join(dir, name, 'game', 'atlas.png'))
  assert.deepEqual(bytes('undo'), bytes('auto'))
  assert.deepEqual(bytes('reset'), bytes('auto'))
  assert.deepEqual(bytes('redo'), bytes('red'))
  const palette = JSON.parse(readFileSync(red.project)).palette
  assert.deepEqual(palette, { sourceHash: original.framing.sourceHash, entries })
  assert.doesNotMatch(JSON.stringify(paths[1].manifest), /palette|sourceHash|texel/)
  for (const invalid of [
    { ...palette, entries: [] },
    { ...palette, entries: entries.concat(entries) },
    { ...palette, sourceHash: 'stale' },
    ...[{ material: 1 }, { color: '#00ggff' }, { texel: '#44c4aa' }, { typo: true }].map((patch) => ({
      ...palette,
      entries: [{ ...entries[0], ...patch }],
    })),
  ]) {
    assert.match(run(['-', 'bad'], { ...job, palette: invalid }, 1).error, /配色|palette|材质|贴图/)
    assert.equal(existsSync(join(dir, 'bad')), false)
  }
})
