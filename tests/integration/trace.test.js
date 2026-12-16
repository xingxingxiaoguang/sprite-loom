import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traceJob } from '../../scripts/cli/trace.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { makeScene } from '../../src/bake.js'
import { resolveInput } from '../../scripts/cli/sources.js'

test('the hover job traces actual winning samples, with separate evidence for light changes and occlusion', async () => {
  const report = await traceJob('jobs/trace.json')
  assert.equal(report.count, 25)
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
  assert.ok(traces.some((e) => e.source.density === 16))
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

  // Request all three densities in one frame. A pass for one cell must
  // never supply a stale color or a different grid to its neighbors.
  const points = [
    [20, 23],
    [23, 23],
    [20, 22],
  ].map(([x, y]) => ({ frame: 1, x, y }))
  const results = traceSurface(cache, world.camera, { ...request, points, anchor: 'color', votes: true })
  assert.deepEqual(
    results.map((r) => r.source.density),
    [4, 8, 16],
  )
  for (const { source } of results) {
    assert.equal(source.pointColor, source.pixel.color)
    assert.equal(source.density, source.pixel.grid)
  }
})

test('area votes resolve a false majority at the seam and retain mixed-light details', async () => {
  const { traces, votes } = await traceJob('jobs/votes.json')
  assert.equal(votes, true)
  const [seam, light, blocked, gold] = traces
  const pixels = [seam.targets[0], seam.source, seam.targets[1]].map((p) => p.pixel)
  assert.deepEqual(
    pixels.map((p) => p.votes.base.ranking[0].color),
    ['#dfd8d4', '#4c4440', '#dfd8d4'],
  )
  assert.deepEqual(
    pixels.map((p) => [p.votes.base.ranking[0].exact, p.votes.base.hits]),
    [
      [11, 12],
      [11, 14],
      [13, 16],
    ],
  )
  for (const { votes: v, color } of pixels) {
    assert.equal(color, '#4c4440')
    assert.equal(v.base.minified, true)
    assert.deepEqual(v.base.bands, [3])
    assert.equal(v.used, 'fine')
    assert.equal(v.fine.grid, 16)
    assert.equal(v.supportUsed, true)
    assert.equal(v.phases.strong, 0)
    assert.deepEqual(
      v.reference.map((r) => r.grid),
      [32, 64],
    )
    for (const ref of v.reference) {
      assert.equal(ref.ranking[0].color, '#4c4440')
      assert.equal(ref.ranking.length, 2)
      assert.ok(ref.candidates > 2)
    }
  }
  for (const { source } of [light, blocked, gold]) {
    assert.deepEqual(source.pixel.votes.base.bands, [2, 3])
    assert.equal(source.density, 8)
  }
  assert.equal(light.source.pixel.color, '#a87924')
  assert.notEqual(light.targets[0].band, light.source.band)
  assert.equal(blocked.targets[1].status, 'occluded')
  assert.equal(blocked.targets[1].pointColor, undefined)
  assert.equal(gold.source.pixel.votes.used, 'fine')
  assert.equal(gold.source.pixel.votes.supportUsed, true)
  assert.deepEqual(gold.source.pixel.votes.fine.margin, { delta: 6, max: 3072 })
})

test('changing only the normals at frame four still changes the visible highlight', async () => {
  const { options } = await resolveInput({ source: 'library:shipsgl-striker', clip: 'Hover' }, process.cwd())
  const world = await makeScene(options)
  const cache = captureGeometry(world, 24)
  const settings = {
    size: 64,
    space: 'aligned',
    loop: true,
    points: [{ frame: 4, x: 25, y: 22 }],
  }
  const normals = cache.normals.slice()
  normals[3] = normals[2]
  const pixel = (pose) => traceSurface(pose, world.camera, settings)[0].source.pixel
  const actual = pixel(cache)
  const previousLight = pixel({ ...cache, normals })
  assert.equal(actual.face, previousLight.face)
  assert.equal(actual.coverage, previousLight.coverage)
  assert.equal(actual.color, '#a87924')
  assert.equal(previousLight.color, '#a68f76')
})

test('the untargeted band scan finds a lost strip between equal-colored marks and only links reciprocal neighbors', async () => {
  const result = await traceJob('jobs/bands.json')
  assert.equal(result.selection, 'bands')
  assert.equal(result.asset, result.framing.sourceHash)
  assert.equal(result.count, 24)
  const strip = result.traces[11].bands.find(
    (b) => b.axis === 'y' && b.sources.join(' ') === '0/1/0 0/0/0 0/1/1',
  )
  assert.deepEqual(strip.spans, [[272, 123, 124], [273, 123, 124]])
  assert.equal(strip.kept, 0)
  assert.equal(strip.samples, 2)
  assert.equal(strip.previous, null)
  assert.equal(strip.next, null)
  let links = 0
  for (const [t, { bands }] of result.traces.entries()) {
    for (const [i, band] of bands.entries()) {
      if (t === 0) assert.equal(band.previous, null)
      if (t === 23) assert.equal(band.next, null)
      if (!band.next) continue
      const next = result.traces[t + 1].bands[band.next - 1]
      assert.equal(next.previous, i + 1)
      assert.equal(next.axis, band.axis)
      assert.deepEqual(next.sources, band.sources)
      links++
    }
  }
  assert.ok(links > 0)
})

test('a common shift identifies new occlusion even with the target held in the same place', async () => {
  const result = await traceJob('jobs/visibility.json')
  assert.equal(result.selection, 'visibility')
  assert.equal(result.visibility, '2/2/0')
  assert.equal(result.asset, result.framing.sourceHash)
  assert.equal(result.count, 24)
  const removed = result.traces.filter((r) => r.aligned === 0)
  assert.deepEqual(
    removed.map((r) => r.frame),
    [4, 6, 13, 14, 20],
  )
  assert.equal(result.traces[5].raw, 9)
  for (const row of removed) {
    assert.equal(row.together, 10)
    assert.deepEqual(row.lostTo, [{ tag: '2/0/0', samples: 10 }])
  }
  const size = (items) => items.reduce((n, r) => n + r.samples, 0)
  for (const row of result.traces) {
    assert.equal(row.status, 'compared')
    assert.equal(row.together - size(row.lostTo) + size(row.gainedFrom), row.aligned)
  }
})
