import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traceJob } from '../../scripts/cli/trace.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { makeScene } from '../../src/bake.js'
import { resolveInput } from '../../scripts/cli/sources.js'

test('the hover job traces actual winning samples, with separate evidence for light changes and occlusion', async () => {
  const report = await traceJob('jobs/trace.json')
  assert.equal(report.count, 39)
  const { traces } = report
  for (const { source: s, targets } of traces) {
    assert.equal(s.status, 'visible')
    assert.equal(s.pointColor, s.pixel.color)
    assert.ok(s.pixel.trackedWinnerHits > 0)
    assert.equal(targets.length, 2)
    assert.ok(targets.every((p) => p.adjacent))
  }
  const at = (frame, x, y) =>
    traces.find(({ source: s }) => s.frame === frame && s.pixel.x === x && s.pixel.y === y)
  const blocked = at(20, 41, 36)
  assert.equal(blocked.targets[1].status, 'occluded')
  assert.notEqual(blocked.targets[1].occluder, blocked.source.face)
  assert.equal(blocked.targets[1].pointColor, undefined)
  const light = at(4, 25, 22)
  assert.equal(light.targets[0].status, 'visible')
  assert.notEqual(light.targets[0].band, light.source.band)
  assert.notEqual(light.targets[0].pointColor, light.source.pointColor)
  assert.ok(traces.some((e) => e.source.density === 8))
  assert.ok(traces.some((e) => e.source.density === 4))
})

test('mixed surfaces can have a stable geometric point with no exact vote for the pixel color', async () => {
  const { options } = await resolveInput({ source: 'library:shipsgl-striker', clip: 'Hover' }, process.cwd())
  const world = await makeScene(options)
  const cache = captureGeometry(world, 24)
  const request = {
    size: 64,
    loop: true,
    space: 'aligned',
    points: [{ frame: 16, x: 22, y: 35, targets: [15, 16, 17] }],
  }
  const [geometry] = traceSurface(cache, world.camera, request)
  const [color] = traceSurface(cache, world.camera, { ...request, anchor: 'color' })
  assert.equal(geometry.source.pixel.trackedWinnerHits, 0)
  assert.notEqual(color.source.face, geometry.source.face)
  assert.deepEqual(
    geometry.targets.map((t) => t.pointColor),
    Array(3).fill(geometry.source.pointColor),
  )
  assert.equal(color.source.pixel.color, geometry.source.pixel.color)
  assert.equal(color.source.pointColor, color.source.pixel.color)
  assert.equal(color.source.density, 8)
  assert.deepEqual(color.source.position, color.targets[1].position)
  assert.equal(color.source.pixel.face, geometry.source.face)
  for (const target of color.targets) assert.equal(target.face, color.source.face)
})
