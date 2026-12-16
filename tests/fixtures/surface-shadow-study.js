import assert from 'node:assert/strict'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'
import { runStudy } from './surface-study.js'
import { organize, shadowEvidence, lightRays, halfShade } from './surface-shadows.js'

const groups = [
  ['womgl-adventurer-4', 'mengl-king', 'Walk', 'Punch_Right'],
  ['adventurers-mage', 'adventurers-knight', 'Walking_A', 'Running_A'],
  ['animals-fox', 'animals-horse', 'Walk', 'Gallop'],
  ['shipsgl-striker', 'shipsgl-zenith', 'Hover', 'Roll'],
]
const n = 64,
  count = 24
const value = (c) => 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255)

function measure(images, frames, edits, links, variant) {
  const result = {
    changed: 0,
    isolated: 0,
    split: 0,
    merged: 0,
    strongMerges: 0,
    strong: 0,
    weak: 0,
    reversed: 0,
    triples: 0,
    flips: [],
  }
  const active = new Set(),
    palette = new Set(),
    counts = []
  for (const [t, f] of frames.entries()) {
    const original = images[t],
      target = original.slice()
    const delta = new Map(variant === 'base' ? [] : edits[t][variant])
    for (const [q, color] of delta) {
      const c = f.cells.get(q)
      assert.ok(
        c.shadows > 0 &&
          color === (variant === 'half' ? halfShade(original[q], c.dark) : c.dark) &&
          color !== original[q] &&
          color >>> 24 === 255,
      )
      target[q] = color
      active.add(c)
      result.changed++
      if (
        !(q % n && delta.has(q - 1)) &&
        !(q % n < n - 1 && delta.has(q + 1)) &&
        !delta.has(q + n) &&
        !delta.has(q - n)
      )
        result.isolated++
    }
    const colors = new Set(target)
    colors.delete(0)
    counts.push(colors.size)
    for (const color of colors) palette.add(color)
    function compare(i, j) {
      if (!original[i] || !original[j]) return
      const from = value(original[i]) - value(original[j])
      const to = value(target[i]) - value(target[j])
      if (Math.abs(from) >= 18) {
        result.strong++
        if (to / from < 0.5) result.weak++
        if (to / from < 0) result.reversed++
      }
      if (original[i] === original[j] && target[i] !== target[j]) result.split++
      if (original[i] !== original[j] && target[i] === target[j]) {
        result.merged++
        if (Math.abs(from) >= 18) result.strongMerges++
      }
    }
    for (let i = 0; i < target.length; i++) {
      assert.equal(original[i] >>> 24, target[i] >>> 24)
      if (i % n !== n - 1) compare(i, i + 1)
      if (i + n < target.length) compare(i, i + n)
    }
  }
  for (const [t, f] of frames.entries()) {
    for (const a of f.cells.values()) {
      const b = links.get(a),
        c = links.get(b)
      if (!c) continue
      result.triples++
      if (active.has(a) === active.has(c) && active.has(a) !== active.has(b)) {
        result.flips.push({
          at: ((t + 1) % count) + 1,
          path: [a, b, c].map((p) => [p.q % n, Math.floor(p.q / n), p.shadows, p.hits]),
          dark: active.has(b),
          face: b.face,
        })
      }
    }
  }
  return { ...result, colors: palette.size, peak: Math.max(...counts) }
}

// Independent follow-up. Check the middle frame's physical surface point
// at all three poses instead of casting from a different tap each time.
function auditFlips(flips, frames, cache, camera) {
  const { primitive } = primitiveMap(cache)
  const requests = frames.map(() => [])
  for (const flip of flips) {
    const t = flip.at - 1
    const [x, y] = flip.path[1]
    const anchor = frames[t].cells.get(y * n + x)
    flip.fixed = []
    for (const i of [0, 1, 2]) requests[(t + i - 1 + count) % count].push({ flip, i, anchor })
  }
  for (const [t, list] of requests.entries()) {
    if (!list.length) continue
    const cast = lightRays(
      cache.positions[t],
      cache.topology,
      primitive,
      (n * camera.zoom) / (camera.right - camera.left),
    )
    for (const { flip, i, anchor } of list) flip.fixed[i] = Number(cast(anchor.face, anchor.weights))
  }
}

function analyze({ id, clip, opaque, sampled: lit, frames, images, cache, world, timeline }) {
  const start = performance.now()
  const { edits, links } = organize(frames, n, timeline.loop)
  const solveMs = performance.now() - start
  const report = { id, clip, opaque, lit, links: links.size }
  for (const [t, row] of edits.entries()) {
    // Very dark pigments may round back to the original. Count only visible changes.
    row.half = row.joint
      .map(([q, dark]) => [q, halfShade(images[t][q], dark)])
      .filter(([q, color]) => color !== images[t][q])
  }
  for (const v of ['base', 'local', 'joint', 'half']) report[v] = measure(images, frames, edits, links, v)
  if (report.half.changed === report.joint.changed) assert.deepEqual(report.half.flips, report.joint.flips)
  auditFlips(report.joint.flips, frames, cache, world.camera)
  if (report.half.changed === report.joint.changed) report.half.flips = report.joint.flips
  else auditFlips(report.half.flips, frames, cache, world.camera)
  return { report, edits, solveMs }
}
await runStudy({
  name: 'surface-shadow',
  variant: 'half',
  evidence: shadowEvidence,
  analyze,
  pilot: groups.map(([a, , ...clips]) => [a, ...clips]),
  holdout: groups.map(([, b, ...clips]) => [b, ...clips]),
})
