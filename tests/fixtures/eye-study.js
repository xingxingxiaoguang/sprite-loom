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
import { composeEyes, eyePlate, eyeVector, solveEyes } from './eye-pairs.js'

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

function location(r, key) {
  const d = r[key]
  if (d && key !== 'single') return d.cells
  const [a, b] = r.winners
  if (a.length !== 1) return
  if (d) return [a[0], d.cells[1]]
  if (b.length === 1) return [a[0], b[0]]
}

// Evaluate on frames actually redrawn by G. Missing and ambiguous winners
// never score zero cost. A shared winner does not prove semantic identity.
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
  for (const k of ['base', 'single', 'separate', 'joint']) {
    let count = 0,
      edge = 0,
      light = 0,
      error = 0,
      bounce = 0
    for (const [t, r] of rows.entries()) {
      if (!r.joint) continue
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
      if (!rows[t - 1]?.joint || !rows[t + 1]?.joint) continue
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
    if (count)
      console.log(
        k,
        'located, edge, bright, vector RMS, reversals',
        count,
        edge,
        light,
        Math.sqrt(error / count).toFixed(3),
        bounce,
      )
  }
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
  const old = [],
    samples = [],
    sources = []
  for (let t = 0; t < images.length; t++) {
    pass.project(t)
    pass.raster(true, (obs) => {
      const s = obs.automatic
      for (let q = 0; q < n * n; q++)
        assert.equal(images[t].readUInt32LE(q * 4), s.cover[q] >= 0.5 ? s.color[q] : 0)
      const prev = single(t, obs),
        cur = both(t, obs)
      old.push(prev)
      samples.push(cur)
      sources.push(eyeWinners(obs, primitive, left, right))
    })
  }
  const rows = composeEyes(samples, n)
  for (const { start, end, complete } of visibleRuns(old)) {
    if (!complete) continue
    const phase = pairPhase(old.slice(start, end), n)
    phase?.path.forEach((v, i) => (rows[start + i].single = v.mark))
  }
  for (const [t, r] of rows.entries()) {
    r.winners = sources[t]
    r.target = eyeVector(r.anchors)
    r.feasible = !!solveEyes([samples[t]], true)
    pass.project(t)
    pass.raster(true, (obs) => {
      for (const key of ['single', 'separate', 'joint']) {
        const draw = r[key]
        if (!draw) continue
        verify(draw, images[t], obs, primitive, key === 'single' ? [brow, right, face] : tags)
        if (key === 'single') continue
        assert.ok(r.visible.every(Boolean))
        const [p, q] = draw.cells
        if (key === 'joint')
          assert.deepEqual([(q % n) - (p % n), Math.floor(q / n) - Math.floor(p / n)], r.target)
      }
    })
  }
  console.log(action.id)
  report(rows, images)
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
