import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { pairTrial, bridgeChoices } from '../fixtures/shared-priority.js'

// Two dark strips share one pixel. Only the lower strip extends into
// the next pixel. A foreground panel can cover just that extension.
function strips(extension, covered = false, height = 7 / 16) {
  const camera = new T.OrthographicCamera(0, 4, 4, 0, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const quad = (w, h, x, y, z) => new T.PlaneGeometry(w, h).translate(x, y, z).toNonIndexed()
  const solid = (color) => new T.MeshBasicMaterial({ color })
  const scene = new T.Scene()
  const bars = new T.Mesh(
    mergeGeometries([
      quad(1, 7 / 16, 1.5, 2.78125, 1),
      quad(0.5 + extension, height, 1.75 + extension / 2, 2 + height / 2, 1),
    ]),
    solid(0x222222),
  )
  const panel = new T.Mesh(
    quad(covered === 'all' ? 2 : 1, 1, covered === 'all' ? 2 : 2.5, 2.5, 2),
    solid(0x226666),
  )
  scene.add(new T.Mesh(quad(4, 4, 2, 2, 0), solid(0xffffff)), bars, panel)
  const c = captureGeometry(
    {
      scene,
      pose() {
        panel.position.x = covered ? 0 : 1
        scene.updateMatrixWorld(true)
      },
      surfaceRef(object) {
        return {
          tag: (i) => (object === bars ? (i < 6 ? 'upper' : 'lower') : object === panel ? 'panel' : 'face'),
        }
      },
    },
    1,
  )
  return (pin, secondary = 'upper') => {
    const trial = pairTrial(4, primitiveMap(c).primitive, pin, secondary)
    const base = cacheRaster(c, null, camera, 4, 4),
      dense = cacheRaster(c, null, camera, 4, 8)
    base.project(0)
    dense.project(0)
    let result
    base.raster(true, (obs) =>
      dense.raster(true, ({ grid }) => {
        const original = structuredClone(obs.automatic)
        result = trial(obs, grid)
        assert.deepEqual(obs.automatic, original)
      }),
    )
    return result
  }
}

const pin = { detail: 'lower', over: ['face'], weight: 16 }
test('a shared stroke must have stronger visible support on an authorized, different cell', () => {
  const run = strips(1)
  const r = run(pin)
  assert.deepEqual([r.first, r.second], [[5], [5]])
  assert.equal(r.weighted.details.status[0], 'kept')
  assert.equal(r.reason, 'added')
  assert.equal(r.priority.color[5], r.weighted.color[5])
  assert.equal(r.priority.color[6], 0xff222222)
  assert.equal(r.weighted.color[6], 0xffffffff)
  assert.equal(run({ ...pin, over: ['other'] }).reason, 'blocked')
  assert.equal(run({ ...pin, weight: 1 }).reason, 'weight')
  assert.throws(() => run({ ...pin, over: ['upper'] }), /重叠/)
  assert.equal(strips(1, true)(pin).reason, 'blocked')
  assert.equal(strips(0.25)(pin).reason, 'weak')
  assert.equal(strips(0.5)(pin).reason, 'weak')
  const hidden = strips(1, 'all')(pin)
  assert.equal(hidden.weighted.details.status[0], 'unseen')
  assert.equal(hidden.priority, hidden.weighted)
  const separate = strips(1, false, 0.75)(pin)
  assert.ok(separate.independent)
  assert.equal(separate.priority, separate.weighted)
})

test('a bridge needs two anchors and current evidence throughout the interval', () => {
  const choose = (text, loop = false) =>
    bridgeChoices(
      [...text].map((s) => ({ independent: s === 'x', reason: s === '+' ? 'added' : 'ordinary' })),
      loop,
    )
  assert.deepEqual(choose('x++x'), [false, true, true, false])
  assert.deepEqual(choose('x+-+x'), Array(5).fill(false))
  assert.deepEqual(choose('+x-x+'), Array(5).fill(false))
  assert.deepEqual(choose('+x-x+', true), [true, false, false, false, true])
  assert.deepEqual(choose('+x++', true), Array(4).fill(false))
})

test('each accepted interval removes exactly two independent-stroke transitions', () => {
  // Exhaust all short sequences of anchors, legal proposals and rejected poses.
  // This property covers presence, not how a visible point moves or changes color.
  for (let n = 1; n <= 8; n++) {
    for (let code = 0; code < 3 ** n; code++) {
      const frames = Array.from({ length: n }, (_, t) => {
        const state = Math.floor(code / 3 ** t) % 3
        return { independent: state === 1, reason: state === 2 ? 'added' : 'ordinary' }
      })
      const before = frames.map((f) => f.independent)
      for (const loop of [false, true]) {
        const keep = bridgeChoices(frames, loop)
        const after = before.map((v, t) => v || keep[t])
        const prev = (t) => (t + n - 1) % n
        const changes = (bits) => bits.filter((v, t) => (loop || t > 0) && v !== bits[prev(t)]).length
        const starts = keep.filter((v, t) => v && !keep[prev(t)]).length
        if (!loop) assert.ok(!keep[0] && !keep[n - 1])
        if (keep.some(Boolean)) assert.ok(before.filter(Boolean).length >= 2)
        assert.ok(keep.every((v, t) => !v || frames[t].reason === 'added'))
        assert.equal(changes(before) - changes(after), 2 * starts)
      }
    }
  }
})
