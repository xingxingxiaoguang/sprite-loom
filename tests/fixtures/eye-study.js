// Run from the repository root with the local library. Output is research only.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolveInput } from '../../scripts/cli/sources.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { fitRegions } from '../../src/pipeline/motion/rigid.js'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { readActionSet } from './read-action-set.js'
import { project, verify, eyeWinners } from './stroke-project.js'
import { modelStrokes, visibleRuns } from './model-strokes.js'
import { pairPhase } from './stroke-phase.js'
import {
  stepTrace,
  centerEvidence,
  composeEyes,
  eyePlate,
  eyeVector,
  solveEyes,
  motionEvidence,
  phaseConflict,
} from './eye-pairs.js'
import { variants as elasticVariants, comparePairs, gapEvidence, sharedBias } from './eye-elastic.js'
import { contactPass } from './contact.js'
import { contrast } from './structure.js'
import { hex } from '../../src/pipeline/render/votes.js'
const n = 128
const samples = [
  ['womgl-punk', ['2/4/1', '2/4/0', '2/3/1', '2/3/0', '2/0/0'], { interact: 'Interact', kick: 'Kick_Left' }],
  ['womgl-formal', ['0/1/3', '0/1/1', '0/1/2', '0/1/0', '0/0/0'], { punch: 'Punch_Right', wave: 'Wave' }],
  [
    'womgl-scifi',
    ['2/2/1', '2/2/0', '2/3/17', '2/3/16', '2/0/0'],
    { interact: 'Interact', hit: 'HitRecieve' },
  ],
]

const holdout = process.argv.includes('--holdout')
const elastic = holdout || process.argv.includes('--elastic')
const extra = elastic ? elasticVariants : []
const center = elastic || process.argv.includes('--center')
const rank = center || process.argv.includes('--rank')
const paths = rank ? ['motion', 'position'] : ['motion']
if (center) paths.push('center')
const outline = rank || process.argv.includes('--outline')
const contact = outline || process.argv.includes('--contact')
if (contact)
  samples.push(
    ['mengl-farmer', ['2/4/1', '2/4/0', '2/1/2', '2/1/1', '2/0/0'], { hit: 'HitRecieve', wave: 'Wave' }],
    [
      'mengl-adventurer',
      ['2/3/1', '2/3/0', '2/1/1', '2/1/0', '2/0/0'],
      { hit: 'HitRecieve', interact: 'Interact' },
    ],
  )

if (outline)
  samples.push([
    'mengl-casual-hoodie',
    ['2/2/1', '2/2/0', '2/1/1', '2/1/0', '2/0/0'],
    { wave: 'Wave', hit: 'HitRecieve' },
  ])

if (rank)
  samples.push([
    'mengl-casual-2',
    ['2/4/1', '2/4/0', '2/2/1', '2/2/0', '2/0/0'],
    { kick: 'Kick_Left', hit: 'HitRecieve' },
  ])

if (center)
  samples.push(
    ['womgl-casual', ['2/2/1', '2/2/0', '2/1/1', '2/1/0', '2/0/0'], { kick: 'Kick_Left', hit: 'HitRecieve' }],
    ['mengl-punk', ['2/1/1', '2/1/0', '2/2/1', '2/2/0', '2/0/0'], { kick: 'Kick_Left', hit: 'HitRecieve' }],
  )

if (holdout) {
  samples.length = 0
  samples.push(
    ['mengl-worker', ['2/4/1', '2/4/0', '2/1/2', '2/1/1', '2/0/0'], { kick: 'Kick_Left', hit: 'HitRecieve' }],
    ['womgl-suit', ['2/2/1', '2/2/0', '2/1/1', '2/1/0', '2/0/0'], { kick: 'Kick_Left', hit: 'HitRecieve' }],
  )
}

function location(r, key) {
  const d = r[key]
  if (d && key !== 'single') return d.cells
  const [a, b] = r.winners
  if (a.length !== 1) return
  if (d) return [a[0], d.cells[1]]
  if (b.length === 1) return [a[0], b[0]]
}

// Historical comparison uses frames drawn by G. The contact experiment
// compares all output frames including fallbacks. Only locate unique pairs.
function report(rows, images) {
  console.log(
    'visible, feasible, E, F, G',
    rows.filter((r) => r.visible.every(Boolean)).length,
    rows.filter((r) => r.feasible).length,
    ...['single', 'separate', 'joint'].map((k) => rows.filter((r) => r[k]).length),
  )
  console.log(
    'joint runs',
    rows.filter((r, i) => r.joint && r.run[0] === i + 1).map((r) => r.run),
  )
  if (contact)
    console.log(
      'corrected runs',
      rows.filter((r, i) => r.corrected && r.contact.run[0] === i + 1).map((r) => r.contact.run),
    )
  const eligible = (r) => r && (contact || r.joint)
  const variants = contact ? ['base', 'joint', 'corrected'] : ['base', 'single', 'separate', 'joint']
  if (outline) {
    variants.push('retained', 'eyesOnly', ...paths, ...extra)
    console.log(
      'outline conflicts, feasible, drawn',
      rows.filter((r) => r.boundary.cells).length,
      rows.filter((r) => r.boundary.feasible).length,
      rows.filter((r) => r.retained).length,
    )
    console.log(
      'eyes only, feasible, drawn, touching original brow',
      rows.filter((r) => r.scope.feasible).length,
      rows.filter((r) => r.eyesOnly).length,
      rows.filter((r) => r.scope.touching).length,
    )
    for (const [i, r] of rows.entries())
      if (r.boundary.cells) console.log('outline', i + 1, JSON.stringify(r.boundary))
  }
  for (const k of variants) {
    let count = 0,
      edge = 0,
      light = 0,
      error = 0,
      bounce = 0
    for (const [t, r] of rows.entries()) {
      if (!eligible(r)) continue
      const pts = location(r, k)
      if (!pts) continue
      count++
      const [l, h] = pts,
        [a, b] = r.anchors
      const dx = (h % n) - (l % n),
        dy = Math.floor(h / n) - Math.floor(l / n)
      error += (dx - b.x + a.x) ** 2 + (dy - b.y + a.y) ** 2
      const patch = new Map(r[k]?.edits ?? [])
      const color = (q) => patch.get(q) ?? images[t].readUInt32LE(4 * q)
      const border = (q) => q % n === 0 || q % n === n - 1 || q < n || q >= n * (n - 1)
      const around = (q) => [q - n, q + 1, q + n, q - 1].map(color)
      if (pts.some((q) => border(q) || around(q).includes(0))) edge++
      else if (pts.every((q) => around(q).every((c) => contrast(hex(color(q)), hex(c)).light > 0.1))) light++
      if (!eligible(rows[t - 1]) || !eligible(rows[t + 1])) continue
      const tri = rows.slice(t - 1, t + 2)
      const cells = tri.map((s) => location(s, k))
      if (!cells.every(Boolean)) continue
      for (const i of [0, 1])
        for (const axis of ['x', 'y']) {
          const turn = ([x, y, z]) => (y - x) * (z - y) < 0
          if (
            turn(cells.map((p) => (axis === 'x' ? p[i] % n : Math.floor(p[i] / n)))) &&
            !turn(tri.map((v) => v.anchors[i][axis]))
          )
            bounce++
        }
    }
    if (count || contact)
      console.log(
        k,
        'located, edge, bright, vector RMS, reversals',
        count,
        edge,
        light,
        count ? Math.sqrt(error / count).toFixed(3) : 'n/a',
        bounce,
      )
  }
}

// Diagnostic only. Keep a single phase across gaps in drawing permission.
// Count the transitions that would remain even if that phase existed.
function inspectRuns(samples, rows) {
  for (const { start, end } of visibleRuns(samples, (r) => r.choices)) {
    const run = samples.slice(start, end)
    const can = rows.slice(start, end).map((r) => r.contact.feasible)
    const usable = run.filter((_, i) => can[i])
    if (usable.length === run.length && rows[start].corrected) continue
    const changes = can.filter((v, i) => i > 0 && v !== can[i - 1]).length
    console.log(
      'visible interval, feasible poses, shared phase, switches',
      start + 1,
      end,
      usable.length,
      !!solveEyes(usable, true),
      changes,
    )
  }
}

// Only the fallback uses the ranking. Never connect across an inactive frame.
function reportRanking(rows) {
  const active = rows.map((r) => !!r.motion && !r.eyesOnly)
  const scores = {}
  for (const key of ['motion', 'position']) {
    let error = 0,
      travel = 0,
      turns = 0
    for (const [t, r] of rows.entries()) {
      if (!active[t]) continue
      for (const side of [0, 1])
        for (const axis of ['x', 'y']) {
          const pos = (i) =>
            axis === 'x' ? rows[i][key].cells[side] % n : Math.floor(rows[i][key].cells[side] / n)
          error += (pos(t) + 0.5 - r.anchors[side][axis]) ** 2
          if (!active[t - 1]) continue
          const shift = pos(t) - pos(t - 1)
          travel += Math.abs(shift)
          if (active[t + 1] && shift * (pos(t + 1) - pos(t)) < 0) turns++
        }
    }
    scores[key] = { error, travel, turns }
  }
  assert.ok(scores.position.error <= scores.motion.error + 1e-9)
  assert.ok(scores.position.travel >= scores.motion.travel)
  console.log('ranked frames', active.filter(Boolean).length, JSON.stringify(scores))
}

// Check the actual drawn cells, independently of how the path was found.
function verifyCenter(last, row, key) {
  const steps = []
  for (const axis of ['x', 'y']) {
    const cell = (q) => (axis === 'x' ? q % n : Math.floor(q / n))
    const shifts = row[key].cells.map((q, i) => cell(q) - cell(last[key].cells[i]))
    const deltas = row.anchors.map((p, i) => p[axis] - last.anchors[i][axis])
    const total = shifts[0] + shifts[1]
    const model = deltas[0] + deltas[1]
    assert.ok(Math.abs(total - model) < 2 && (total === 0 || total * model > 0))
    for (const [side, shift] of shifts.entries()) {
      const delta = deltas[side]
      if (Math.abs(shift - delta) >= 1) steps.push({ side, axis, shift, delta })
    }
  }
  if (key === 'center') row.steps = steps
  else row[key].steps = steps
}

function nextToBrow(q, brows) {
  return brows.some(
    (p) => Math.abs((p % n) - (q % n)) + Math.abs(Math.floor(p / n) - Math.floor(q / n)) === 1,
  )
}

function checkElastic(row, key) {
  const draw = row[key]
  const [p, q] = draw.cells
  const x = (q % n) - (p % n),
    y = Math.floor(q / n) - Math.floor(p / n)
  const [a, b] = row.anchors
  assert.ok(Math.max(Math.abs(x), Math.abs(y)) >= 2)
  for (const [axis, offset] of [
    ['x', x],
    ['y', y],
  ]) {
    const d = b[axis] - a[axis]
    assert.ok(offset === Math.floor(d) || offset === Math.ceil(d))
    const cell = (v) => (axis === 'x' ? v % n : Math.floor(v / n))
    assert.ok(Math.abs(cell(p) + cell(q) + 1 - (a[axis] + b[axis])) < 2)
  }
  if (key === 'width') assert.equal(y, row.target[1])
  if (key === 'tilt') assert.equal(x, row.target[0])
}

async function measure(job, tags, action, pack) {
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
  const [left, right, , brow, face] = tags
  const single = modelStrokes(cache, fit, w.camera, n, [brow, right, face], true, { width: 1, scoped: true })
  const both = eyePlate(cache, fit, w.camera, n, tags)
  const recheck = contact && contactPass(cache, fit, w.camera, n, [left, right], face)
  const preserve = outline && eyePlate(cache, fit, w.camera, n, tags, { keepOutline: true })
  const narrowTags = [left, right, face]
  const narrow = outline && eyePlate(cache, fit, w.camera, n, narrowTags, { keepOutline: true })
  const limited = []
  const held = []
  const corrected = []
  const old = [],
    samples = [],
    sources = []
  for (let t = 0; t < images.length; t++) {
    const collect = (obs, visibility) => {
      const s = obs.automatic
      for (let q = 0; q < n * n; q++)
        assert.equal(images[t].readUInt32LE(q * 4), s.cover[q] >= 0.5 ? s.color[q] : 0)
      const prev = single(t, obs),
        cur = both(t, obs)
      old.push(prev)
      samples.push(cur)
      sources.push(eyeWinners(obs, primitive, left, right))
      if (visibility) corrected.push(both(t, obs, visibility))
      if (outline) {
        held.push(preserve(t, obs, visibility))
        limited.push(narrow(t, obs, visibility))
      }
    }
    if (recheck) recheck(t, ({ base, local }) => collect(base, local.grid))
    else {
      pass.project(t)
      pass.raster(true, collect)
    }
  }
  const rows = composeEyes(samples, n)
  if (contact)
    for (const [i, { visible, run, reason, joint }] of composeEyes(corrected, n).entries()) {
      rows[i].contact = { visible, run, reason, feasible: !!solveEyes([corrected[i]], true) }
      if (samples[i].visible.every(Boolean) && visible.every(Boolean)) {
        assert.deepEqual(corrected[i].choices, samples[i].choices)
        assert.deepEqual(corrected[i].removed, samples[i].removed)
      }
      rows[i].corrected = joint
    }
  if (outline) {
    for (const [variant, info, poses] of [
      ['retained', 'boundary', held],
      ['eyesOnly', 'scope', limited],
    ]) {
      for (const [i, r] of composeEyes(poses, n).entries()) {
        assert.deepEqual(r.run, rows[i].contact.run)
        assert.deepEqual(r.visible, rows[i].contact.visible)
        assert.deepEqual(r.anchors, rows[i].anchors)
        const entry = poses[i]
        if (variant === 'retained') {
          if (!entry.outline) assert.deepEqual(entry, corrected[i])
          if (rows[i].corrected) assert.deepEqual(r.joint, rows[i].corrected)
        }
        rows[i][info] = { cells: entry.outline, reason: r.reason, feasible: !!solveEyes([entry], true) }
        rows[i][variant] = r.joint
      }
    }
    for (const key of paths) {
      const solved = composeEyes(limited, n, {
        follow: true,
        positionFirst: key !== 'motion',
        centerFallback: key === 'center',
      })
      for (const [i, r] of solved.entries()) {
        if (rows[i].eyesOnly) assert.deepEqual(rows[i].eyesOnly, r.joint)
        if (key === 'position') assert.equal(!!r.joint, !!rows[i].motion)
        if (key === 'center' && rows[i].position) assert.deepEqual(r.joint, rows[i].position)
        rows[i][key] = r.joint
      }
    }
    if (elastic) {
      comparePairs(limited, rows, n)
      for (const r of rows) {
        assert.equal(!!r.audit?.exact, r.scope.feasible)
        if (r.center) for (const key of extra) assert.deepEqual(r[key], r.center)
      }
    }
    console.log('motion frames', rows.filter((r) => r.motion).length)
  }
  for (const { start, end, complete } of visibleRuns(old)) {
    if (!complete) continue
    const phase = pairPhase(old.slice(start, end), n)
    phase?.path.forEach((v, i) => (rows[start + i].single = v.mark))
  }
  const originalBrows = []
  for (const [t, r] of rows.entries()) {
    r.winners = sources[t]
    r.target = eyeVector(r.anchors)
    r.feasible = !!solveEyes([samples[t]], true)
    pass.project(t)
    pass.raster(true, (obs) => {
      for (const key of [
        'single',
        'separate',
        'joint',
        'corrected',
        'retained',
        'eyesOnly',
        ...paths,
        ...extra,
      ]) {
        const draw = r[key]
        if (!draw) continue
        const path = paths.includes(key) || extra.includes(key)
        const limitedInk = key === 'eyesOnly' || path
        const allowed = key === 'single' ? [brow, right, face] : limitedInk ? narrowTags : tags
        verify(draw, images[t], obs, primitive, allowed)
        if (key === 'single') continue
        if (limitedInk) {
          // Brow labels belong to this post-hoc audit only. They are never passed to the three-tag solver.
          const brows = (originalBrows[t] ??= eyeWinners(obs, primitive, tags[2], tags[3]).flat())
          const touching = draw.cells.some((p) => nextToBrow(p, brows))
          if (path) r[key + 'Touching'] = touching
          else r.scope.touching = touching
          assert.ok(draw.cells.every((p) => !brows.includes(p)))
        }
        const check = key === 'retained' ? r.boundary : limitedInk ? r.scope : null
        if (check) {
          if (!r.corrected || limitedInk)
            for (const q of r.winners.flat()) {
              assert.ok(draw.cells.includes(q) || draw.edits.some(([p]) => p === q), 'stale eye')
            }
          for (const c of check.cells ?? []) {
            const side = tags.indexOf(c.winners[0])
            assert.ok(c.eligible && c.before >= 8 && c.after < 8)
            assert.equal(draw.cells[side], c.q)
            assert.ok(r.winners[side].includes(c.q))
            assert.ok(!draw.edits.some(([q]) => q === c.q))
          }
        }
        assert.ok((key === 'corrected' || check ? r.contact.visible : r.visible).every(Boolean))
        if (extra.includes(key)) {
          checkElastic(r, key)
          if (r.center) continue
          if (key === 'shared' && rows[t - 1]?.shared)
            assert.deepEqual(sharedBias(r, n), sharedBias(rows[t - 1], n))
        }
        if (((key === 'center' && !r.position) || draw.via === 'center') && rows[t - 1]?.[key]) {
          verifyCenter(rows[t - 1], r, key)
        } else if (path && !r.eyesOnly && rows[t - 1]?.[key]) {
          for (const [side, cell] of draw.cells.entries()) {
            const last = rows[t - 1]
            const prev = last[key].cells[side]
            const u = last.anchors[side],
              v = r.anchors[side]
            assert.ok(Math.abs((cell % n) - (prev % n) - (v.x - u.x)) < 1)
            assert.ok(Math.abs(Math.floor(cell / n) - Math.floor(prev / n) - (v.y - u.y)) < 1)
          }
        }
        const [p, q] = draw.cells
        if (key !== 'separate' && !extra.includes(key))
          assert.deepEqual([(q % n) - (p % n), Math.floor(q / n) - Math.floor(p / n)], r.target)
      }
    })
  }
  console.log(action.id)
  report(rows, images)
  if (rank) reportRanking(rows)
  if (center)
    console.log(
      'new center frames, exceptions',
      rows.filter((r) => r.center && !r.position).length,
      JSON.stringify(rows.flatMap((r, t) => (r.steps ?? []).map((step) => ({ frame: t + 1, ...step })))),
    )
  if (contact) inspectRuns(corrected, rows)
  if (outline)
    for (const { start, end } of visibleRuns(limited, (r) => r.choices)) {
      const run = limited.slice(start, end)
      const row = rows[start]
      if (row.shared?.via) {
        const touches = (pair, i) => pair.some((p) => nextToBrow(p.y * n + p.x, originalBrows[start + i]))
        const evidence = gapEvidence(run, sharedBias(row, n), row.shared.via === 'center', touches)
        const actual = rows.slice(start, end).filter((r) => r.sharedTouching).length
        assert.ok(evidence.blocked.length <= evidence.minimum && evidence.minimum <= actual)
        row.gap = { actual, minimum: evidence.minimum, blocked: evidence.blocked.map((i) => i + start + 1) }
        console.log('brow gap', start + 1, end, JSON.stringify(row.gap))
      }
      const set = phaseConflict(run)
      if (set) {
        const evidence = motionEvidence(run)
        console.log('motion evidence', start + 1, JSON.stringify(evidence))
        if (rank && evidence.blocked) {
          const [a, b] = evidence.blocked
          const trace = stepTrace(run)
          const window = stepTrace(run.slice(a, b + 1))
          assert.equal(window.at(-1).each.length, 0)
          if (center)
            assert.ok(rows.slice(start, end).every((r) => !!r.center === !!trace.at(-1).center.length))
          if (center && rows[start].center) {
            for (const [i, info] of centerEvidence(run).entries()) {
              const cells = rows[start + i].center.cells
              const selected = trace[i].pairs.findIndex(
                ([x, y, u, v]) => cells[0] === y * n + x && cells[1] === v * n + u,
              )
              assert.ok(info.viable.includes(selected))
              rows[start + i].options = info
            }
          }
          for (const [i, entry] of trace.entries()) rows[start + i].reach = entry
          console.log(
            'blocked steps',
            JSON.stringify({ first: start + a + 1, window, centerComplete: !!trace.at(-1).center.length }),
          )
        }
      }
      if (set)
        console.log(
          'incompatible offsets',
          JSON.stringify(set.map(({ i, boxes }) => ({ frame: start + i + 1, boxes }))),
        )
    }
  return rows
}

mkdirSync('assets/runs', { recursive: true })
const dir = mkdtempSync('assets/runs/eye-pairs-')
console.log(dir)
for (const [name, tags, clips] of samples) {
  const path = dir + '/' + name
  const job = project(name, Object.keys(clips), path, clips),
    pack = readActionSet(path + '/game')
  for (const action of job.actions) {
    const rows = await measure(job, tags, action, pack)
    writeFileSync(path + '/' + action.id + '.json', JSON.stringify(rows))
  }
}
