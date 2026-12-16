// Run from the repository root with the local library. Research outputs stay in assets/.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { hex } from '../../src/pipeline/render/votes.js'
import { modelStrokes, visibleRuns } from './model-strokes.js'
import { pairPhase } from './stroke-phase.js'
import { readActionSet } from './read-action-set.js'
import { contrast } from './structure.js'

const clips = { punch: 'Punch_Right', wave: 'Wave', interact: 'Interact', kick: 'Kick_Left' }
const samples = [
  ['womgl-formal', ['0/1/0', '0/1/1', '0/0/0'], ['punch', 'wave']],
  ['womgl-adventurer-4', ['2/1/1', '2/2/0', '2/0/0'], ['punch', 'wave']],
  ['womgl-punk', ['2/3/0', '2/4/0', '2/0/0'], ['interact', 'kick']],
]
const n = 128
const read = (p) => JSON.parse(readFileSync(p))
function bake(job, ...args) {
  const r = JSON.parse(
    execFileSync(process.execPath, ['scripts/cli/spriteloom.js', 'project', '-', ...args], {
      input: JSON.stringify(job),
      maxBuffer: 16777216,
    }),
  )
  assert.deepEqual(r.errors, [])
  return r
}

function project(name, ids, path) {
  const job = read('jobs/native-size.json')
  job.source = 'library:' + name
  job.actions.length = 2
  const view = bake(job)
  job.pixelsPerUnit = (90 * view.pixelsPerUnit) / view.views[0].projected[0].first[1]
  job.framing = bake(job).framing
  delete job.pixelsPerUnit
  job.actions = ids.map((id) => ({ id, clip: clips[id], loop: false }))
  const r = bake(job, path)
  console.log(name, r.framing.sourceHash, r.errors, r.warnings, r.queue)
  assert.deepEqual([r.warnings, r.queue], [[], []])
  return read(path + '/author/project.json')
}

function taps(grid, q) {
  const start = 16 * n * Math.floor(q / n) + 4 * (q % n)
  return Array.from({ length: 16 }, (_, j) => {
    const k = start + 4 * n * (j >> 2) + (j % 4)
    return grid.faces[k] ? grid.tags[k] : null
  })
}

// Inspect completed output only. These colors never enter candidate selection.
function surround(mark, rgba) {
  const q = mark.cells[1],
    patch = new Map(mark.edits)
  const color = (i) => patch.get(i) ?? rgba.readUInt32LE(4 * i)
  if (q % n === 0 || q % n === n - 1 || q < n || q >= n * (n - 1)) return 'edge'
  const neighbors = [q - n, q + 1, q + n, q - 1].map(color)
  if (neighbors.includes(0)) return 'edge'
  const light = neighbors.map((c) => contrast(hex(color(q)), hex(c)).light)
  return Math.min(...light) > light[0] / 2 ? 'open' : 'dark'
}

function verify(mark, rgba, { grid, automatic: s }, primitive, pair) {
  for (const [q, rgb] of mark.edits) {
    assert.equal(rgba[4 * q + 3], 255)
    assert.equal(rgb >>> 24, 255)
    const tags = taps(grid, q)
    const start = 16 * n * Math.floor(q / n) + 4 * (q % n)
    for (let j = 0; j < 16; j++) {
      const k = start + 4 * n * (j >> 2) + (j % 4)
      if (grid.faces[k] && primitive[grid.faces[k]] === primitive[s.face[q]] && grid.rgba[k] === s.color[q])
        assert.ok(pair.includes(tags[j]))
    }
  }
}

function reversals(rows, key) {
  const out = []
  for (const axis of ['x', 'y']) {
    const anchor = rows.map(({ anchors: [a, b] }) => (a[axis] + b[axis]) / 2)
    const pos = rows.map((r) => (axis === 'x' ? r[key].cells[1] % n : Math.floor(r[key].cells[1] / n)))
    for (let i = 1; i < rows.length - 1; i++) {
      const turn = (v) => (v[i] - v[i - 1]) * (v[i + 1] - v[i]) < 0
      if (turn(pos) && !turn(anchor)) out.push([rows[i].frame, axis])
    }
  }
  return out
}

// Post-hoc diagnostic. A single winning cell can represent several sources.
// Never use these checks to generate the placement candidates.
function compareEyes({ grid, automatic: s }, primitive, left, right, other, row) {
  const winners = [new Set(), new Set()]
  for (let k = 0; k < grid.faces.length; k++) {
    if (!grid.faces[k]) continue
    const tag = grid.tags[k]
    if (tag !== left && tag !== right) continue
    const q = Math.floor(k / (16 * n)) * n + Math.floor((k % (4 * n)) / 4)
    if (s.cover[q] >= 0.5 && primitive[s.face[q]] === primitive[grid.faces[k]] && s.color[q] === grid.rgba[k])
      winners[Number(tag === right)].add(q)
  }
  return {
    dy: row.anchors[1].y - other.anchors[1].y,
    winners: winners.map((set) => [...set]),
    legalRows: row.options?.map((p) => Math.floor(p.cells[1] / n)) ?? [],
  }
}

async function study(job, pair, action, pack) {
  const { options } = await resolveInput({ source: job.source, clip: action.clip }, process.cwd())
  const w = await makeScene({
    ...options,
    size: n,
    frames: 24,
    framing: job.framing,
    loop: false,
    details: 'scan',
  })
  const cache = captureGeometry(w, 24),
    fit = fitRegions(cache, w.camera, n)
  const pass = cacheRaster(cache, fit, w.camera, n, 4),
    { primitive } = primitiveMap(cache)
  const images = pack.action(action.id).frames.map((f) => pack.pixels(f))
  const rows = images.map((_, i) => ({ frame: i + 1 }))
  for (const [key, settings] of Object.entries({
    wide: {},
    thin: { width: 1 },
    scoped: { width: 1, scoped: true },
  })) {
    let conflicts
    const onConflict = (q, reason, before, after) =>
      conflicts.push({ q, reason, before: taps(before, q), after: taps(after, q) })
    const paint = modelStrokes(cache, fit, w.camera, n, pair, true, { ...settings, onConflict })
    const other =
      key === 'scoped' && action.id === 'interact'
        ? modelStrokes(cache, fit, w.camera, n, ['2/3/1', '2/4/1', pair[2]], true)
        : null
    const samples = images.map((rgba, t) => {
      pass.project(t)
      let r
      pass.raster(true, (obs) => {
        const s = obs.automatic
        for (let q = 0; q < n * n; q++)
          assert.equal(rgba.readUInt32LE(q * 4), s.cover[q] >= 0.5 ? s.color[q] : 0)
        conflicts = []
        r = paint(t, obs)
        if (other) rows[t].eyes = compareEyes(obs, primitive, '2/4/1', pair[1], other(t, obs), r)
        for (const mark of r.options ?? (r.free ? [r.free] : [])) verify(mark, rgba, obs, primitive, pair)
        rows[t][key + 'Status'] = r.reason ?? 'ready'
        if (key === 'scoped') Object.assign(rows[t], { anchors: r.anchors, visible: r.visible, conflicts })
      })
      return r
    })
    const runs = visibleRuns(samples)
    for (const { start, end, complete } of runs) {
      if (!complete) continue
      const segment = rows.slice(start, end)
      segment.forEach((r, i) => (r[key] = samples[start + i].free))
      if (key !== 'scoped') continue
      const input = samples.slice(start, end)
      const solution = pairPhase(input, n)
      if (!solution) continue
      for (const [i, r] of segment.entries()) {
        r.phase = solution.path[i].mark
        r.surround = surround(r.phase, images[start + i])
        r.possible = input[i].options.some((p) => surround(p, images[start + i]) === 'open')
      }
      const rms = (k) => Math.sqrt(segment.reduce((s, r) => s + r[k].cost, 0) / (2 * segment.length))
      console.log(
        'phase',
        start + 1,
        end,
        solution.offset,
        solution.margin,
        'reversals',
        reversals(segment, 'scoped'),
        reversals(segment, 'phase'),
        'rms',
        rms('scoped'),
        rms('phase'),
      )
    }
    console.log(
      action.id,
      key,
      'available',
      samples.filter((r) => r.free).length,
      'intervals',
      runs.map((r) => [r.start + 1, r.end, r.complete]),
    )
  }
  for (const key of ['wide', 'thin', 'scoped', 'phase']) {
    const selected = rows.filter((r) => r[key])
    console.log(
      key,
      selected.length,
      selected.reduce((s, r) => s + r[key].edits.length, 0),
    )
  }
  console.log(
    'D/E differ',
    rows
      .filter((r) => JSON.stringify(r.scoped?.edits) !== JSON.stringify(r.phase?.edits))
      .map((r) => r.frame),
  )
  console.log(
    'open, edge, dark, possible',
    ...['open', 'edge', 'dark'].map((k) => rows.filter((r) => r.surround === k).length),
    rows.filter((r) => r.possible).length,
  )
  const paired = rows.filter((r) => r.phase && r.eyes?.winners.every((v) => v.length === 1))
  if (paired.length) {
    const y = (q) => Math.floor(q / n)
    const left = (r) => y(r.eyes.winners[0][0])
    console.log(
      'both eyes, aligned before, lower after, no aligned option',
      paired.length,
      paired.filter((r) => left(r) === y(r.eyes.winners[1][0])).length,
      paired.filter((r) => left(r) < y(r.phase.cells[1])).length,
      paired.filter((r) => !r.eyes.legalRows.includes(left(r))).map((r) => r.frame),
    )
  }
  return rows
}

mkdirSync('assets/runs', { recursive: true })
const dir = mkdtempSync('assets/runs/stroke-runs-')
console.log(dir)
for (const [name, pair, ids] of samples) {
  const path = dir + '/' + name,
    job = project(name, ids, path),
    pack = readActionSet(path + '/game')
  for (const action of job.actions) {
    const rows = await study(job, pair, action, pack)
    writeFileSync(path + '/' + action.id + '.json', JSON.stringify(rows))
  }
}
