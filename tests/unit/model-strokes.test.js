import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureGeometry } from '../../src/inputs/cache.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { distanceChange, modelStrokes, placeStrokes } from '../fixtures/model-strokes.js'

test('model distance is invariant to rigid motion but not local deformation', () => {
  const a = [0, 0, 0, 2, 0, 0, 0, 1, 0]
  const b = [1, 2, 3, 1, 4, 3, 0, 2, 3]
  assert.equal(distanceChange([a, b], [0, 1, 2]), 0)
  b[6] = -1
  assert.equal(distanceChange([a, b], [0, 1, 2]), 1)
})

test('a stroke can move to supported skin, never across a blocked separating row', () => {
  const points = [
    { x: 3, y: 1.5 },
    { x: 3.5, y: 3.5 },
  ]
  const permit = (q, i) => [8, 9, 14, 15, 21].includes(q) && i !== 1
  assert.equal(placeStrokes(6, points, permit, true), undefined)
  const mark = placeStrokes(6, points, permit, false)
  assert.deepEqual(mark.cells, [8, 9, 21])
  assert.deepEqual(mark.moved, [21])
  assert.equal(
    placeStrokes(6, points, (q, i) => q !== 14 && permit(q, i), false),
    undefined,
  )
  assert.equal(placeStrokes(6, points.toReversed(), permit, false), undefined)
})

test('rebuilding the substrate preserves the model and cancels on hidden or deforming ink', () => {
  const n = 8,
    camera = new T.OrthographicCamera(0, n, n, 0, 0.1, 10),
    scene = new T.Scene()
  camera.position.z = 5
  camera.updateMatrixWorld()
  function add(tag, w, h, x, y, z, color) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color }))
    m.position.set(x, n - y, z)
    m.name = tag
    scene.add(m)
    return m
  }
  add('base', 8, 8, 4, 4, 0, 0xcca677)
  add('a', 1, 0.5, 4, 3, 1, 0x222222)
  const lower = add('b', 0.5, 0.5, 4.25, 3.75, 1, 0x333333)
  const cover = add('other', 3, 3, 4, 4, 2, 0x555555)
  function probe(deform) {
    const c = captureGeometry(
      {
        scene,
        pose: (u) => {
          cover.position.x = u === 0 || deform ? 20 : 4
          lower.position.x = u && deform ? 5 : 4.25
          scene.updateMatrixWorld(true)
        },
        surfaceRef: (o) => ({ tag: () => o.name }),
      },
      2,
    )
    const pass = cacheRaster(c, null, camera, n, 4)
    const original = c.layouts.map((l) => l.index.slice())
    const paint = modelStrokes(c, null, camera, n, ['a', 'b', 'base'], true)
    const rows = []
    for (let t = 0; t < 2; t++) {
      pass.project(t)
      pass.raster(true, (obs) => {
        const before = obs.automatic.color.slice()
        rows.push(paint(t, obs))
        assert.deepEqual(obs.automatic.color, before)
      })
    }
    assert.deepEqual(
      c.layouts.map((l) => l.index),
      original,
    )
    return rows
  }
  const [first, second] = probe(false)
  assert.ok(first.free.edits.length)
  assert.ok(first.free.moved.length)
  assert.equal(second.reason, 'hidden')
  assert.deepEqual(
    probe(true).map((r) => r.reason),
    ['deformed', 'deformed'],
  )
})
