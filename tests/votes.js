// Read-only P2 study. Keep the discovery set fixed: these are paired
// counterfactuals at known locations, never whole-clip defect counts.
import { readFileSync } from 'node:fs'
import { resolveInput } from '../scripts/cli/sources.js'
import { makeScene } from '../src/bake.js'
import { captureGeometry } from '../src/inputs/cache.js'
import { traceSurface } from '../src/pipeline/render/trace.js'

const job = JSON.parse(readFileSync('jobs/trace.json'))
const { clips } = JSON.parse(readFileSync('jobs/hover.json'))
function distance(a, b) {
  const rgb = (hex, i) => parseInt(hex.slice(i, i + 2), 16)
  return Math.max(...[1, 3, 5].map((i) => Math.abs(rgb(a, i) - rgb(b, i))))
}
function flash([a, b, c]) {
  return distance(a, c) <= 8 && Math.min(distance(a, b), distance(c, b)) >= 48
}
const triple = ({ source, targets }) => [targets[0], source, targets[1]]
const visible = (points) => points.every((p) => p?.pixel?.color)
const samePoint = (points) =>
  points.every((p) => p.status === 'visible' && p.pointColor === points[1].pointColor)
const flashes = (points) => flash(points.map((p) => p.pixel.color))
const comparable = (ballots) =>
  ballots.every(
    (v) =>
      v.batch === ballots[1].batch &&
      v.reference.every((r) => r.hits && r.covered * 2 >= r.grid ** 2 && r.batches[0].id === v.batch),
  )
const sensitive = (ballots) => ballots.some((v) => v.phases.strong > 0)
const key = ({ frame, x, y }) => [frame, x, y].join(',')

// One nearby control per positive, matched without inspecting phase scores.
// Require identical frame, center coverage and grid. Do not reuse controls.
function controls(positives, trace) {
  const probes = new Map()
  const neighborhoods = positives.map(({ source: { frame, pixel } }) => {
    const nearby = []
    for (let y = pixel.y - 2; y <= pixel.y + 2; y++)
      for (let x = pixel.x - 2; x <= pixel.x + 2; x++) {
        const d = (x - pixel.x) ** 2 + (y - pixel.y) ** 2
        if (!d || x < 0 || y < 0 || x >= 64 || y >= 64) continue
        const point = { frame, x, y }
        probes.set(key(point), point)
        nearby.push({ id: key(point), d })
      }
    return nearby.sort((a, b) => a.d - b.d)
  })
  if (!probes.size) return []
  const found = new Map()
  const candidates = [...probes.values()]
  trace(candidates, false).forEach((record, i) => {
    const points = triple(record)
    if (visible(points) && samePoint(points) && !flashes(points))
      found.set(key(candidates[i]), record.source.pixel)
  })
  const pairs = []
  neighborhoods.forEach((nearby, i) => {
    const { pixel } = positives[i].source
    const match = nearby.find(
      ({ id }) => found.get(id)?.coverage === pixel.coverage && found.get(id).grid === pixel.grid,
    )
    if (!match) return
    found.delete(match.id)
    pairs.push({ point: probes.get(match.id), positive: i })
  })
  if (!pairs.length) return []
  return trace(
    pairs.map((p) => p.point),
    true,
  ).flatMap((record, i) => {
    const votes = triple(record).map((p) => p.pixel.votes)
    return comparable(votes) ? [{ positive: pairs[i].positive, sensitive: sensitive(votes) }] : []
  })
}

const rows = []
for (const { id, source } of clips) {
  const { options } = await resolveInput({ ...job, source }, process.cwd())
  const world = await makeScene(options)
  const cache = captureGeometry(world, 24)
  const trace = (points, votes) => traceSurface(cache, world.camera, { ...job, size: 64, points, votes })
  const traces = trace(job.points, true)
  const row = {
    id,
    found: traces.length,
    projected: 0,
    samePoint: 0,
    comparable: 0,
    exact: 0,
    dense16: 0,
    dense32: 0,
    sensitive: 0,
    both: 0,
    close: 0,
    pairs: 0,
    positive: 0,
    control: 0,
  }
  const positives = []
  for (const record of traces) {
    const points = triple(record)
    if (!visible(points) || !flashes(points)) continue
    row.projected++
    if (!samePoint(points)) continue
    row.samePoint++
    const ballots = points.map((p) => p.pixel.votes)
    if (!comparable(ballots)) continue
    row.comparable++
    positives.push(record)
    const actual = ballots.map((v) => v[v.used])
    if (flash(actual.map((r) => r.exactWinner))) row.exact++
    const [lo, hi] = [0, 1].map((i) => ballots.map((v) => v.reference[i].ranking[0].color))
    if (flash(lo)) row.dense16++
    if (flash(hi)) row.dense32++
    if (sensitive(ballots)) {
      row.sensitive++
      if (!flash(lo) && !flash(hi) && lo.every((color, i) => distance(color, hi[i]) <= 8)) row.both++
    }
    if (
      actual.some((r) =>
        r.ranking.some(
          (c) => distance(c.color, r.ranking[0].color) >= 48 && r.ranking[0].support - c.support <= 48,
        ),
      )
    )
      row.close++
  }
  for (const pair of controls(positives, trace)) {
    row.pairs++
    // Include all three times for both sides of the matched pair.
    const record = positives[pair.positive]
    if (sensitive(triple(record).map((p) => p.pixel.votes))) row.positive++
    if (pair.sensitive) row.control++
  }
  rows.push(row)
}
const total = { id: 'total' }
for (const key of Object.keys(rows[0]).slice(1)) total[key] = rows.reduce((n, r) => n + r[key], 0)
console.table([...rows, total])
