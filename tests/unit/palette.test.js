import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { resolvePixels } from '../../src/pipeline/render/resolve.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'

test('editing just the four A votes can switch a 4/5/7 ballot from B to C at every density', () => {
  const A = 0xff141414,
    B = 0xff282828,
    C = 0xfffafafa,
    D = 0xff3535f2
  for (const density of [4, 8, 16]) {
    const solve = resolvePixels(1, 4, { primitive: [0, 1], textured: [false, density > 4] })
    function render(accent) {
      const grid = (n) => ({
        minified: [0, +(density === 16)],
        bands: new Uint8Array(n * n).fill(2),
        faces: new Uint32Array(n * n).fill(1),
        rgba: Uint32Array.from({ length: n * n }, (_, i) => (i % 16 < 4 ? accent : i % 16 < 9 ? B : C)),
      })
      let used = 4
      const result = solve(grid(4), (_, n) => {
        used = n
        return grid(n)
      })
      assert.equal(used, density)
      return result
    }
    const base = render(A),
      edit = render(D)
    assert.equal(base.color[0], B)
    assert.equal(edit.color[0], C)
    for (const key of ['cover', 'owner', 'face']) assert.deepEqual(base[key], edit[key])
    assert.deepEqual(render(A), base)
  }
})

test('different texels share an exact highlight, but an equally bright occluder votes separately', () => {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(0, 1, 1, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const map = new T.DataTexture(new Uint8Array([240, 240, 240, 255, 250, 250, 250, 255]), 2, 1)
  const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map }))
  const front = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  scene.add(back, front)
  back.position.set(0.5, 0.5, 0)
  function pose(t) {
    const frame = Math.round(t * 4)
    front.position.set(0.5, 0.5, frame === 2 ? 1 : -1)
    const normal = back.geometry.attributes.normal
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, frame ? 1 : 0, frame ? 0 : 1)
    scene.updateMatrixWorld(true)
  }
  const cache = captureGeometry({ scene, pose }, 4)
  const probes = traceSurface(cache, camera, {
    size: 1,
    loop: false,
    anchor: 'color',
    votes: true,
    points: [1, 2, 3, 4].map((frame) => ({ frame, x: 0, y: 0 })),
  })
  const [base, highlight, blocked, reveal] = probes.map((p) => p.source.pixel)
  const list = (p) => p.votes.sources.map((s) => [s.texel, s.band, s.exact, s.nearest])
  assert.equal(base.grid, 8)
  assert.deepEqual(list(base), [['#f0f0f0', 2, 32, [3, 3]]])
  assert.equal(highlight.grid, 4)
  assert.equal(highlight.color, '#ffffff')
  assert.deepEqual(list(highlight), [
    ['#f0f0f0', 3, 8, [1, 1]],
    ['#fafafa', 3, 8, [2, 1]],
  ])
  assert.equal(blocked.color, highlight.color)
  assert.deepEqual(list(blocked), [[null, 2, 16, [1, 1]]])
  assert.deepEqual(reveal, highlight)
})
