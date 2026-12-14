import assert from 'node:assert/strict'
import { compare } from '../src/bake.js'
import { runs } from '../src/continuity.js'
import { proposeBursts } from '../src/bursts.js'
import { renderB2, score, stressInput, visorReference, compareWindow } from './stress-case.js'
import {
  pairs,
  pairedInput,
  variants,
  measure,
  mismatch,
  relaxed,
  referenceImages,
  heldOut,
  squashInput,
  prepare,
} from './burst-case.js'

const options = { model: 'sprout', size: 64, frames: 24, outline: false, control: false }
const clean = (await stressInput({ hits: [] })).cache
const rows = []
const windows = []
for (const pair of pairs)
  for (const count of [6, 7]) {
    const i = await pairedInput(pair, count)
    const old = variants(i, i.recovery)
    const trial = variants(i, relaxed(i))
    const action =
      pair.name === 'split' ? (count === 6 ? 'split6' : 'bursts') : count === 6 ? 'hold6' : 'hold'
    const r = await compare({ ...options, action })
    const ref = referenceImages(i, clean)
    assert.equal(mismatch(r.b24.frames, old.auto), 0)
    assert.equal(mismatch(r.b25.frames, ref), 0)
    const known = visorReference(i)
    assert.deepEqual(r.b25.visor.changes, score(known, i).switches)
    const times = Array.from(known.keys())
    const transitions = times.filter(
      (t) => i.hits.includes(t) !== i.hits.includes((t + times.length - 1) % times.length),
    )
    for (const [route, images] of [
      ['B2.4', r.b24.frames],
      ['B2.5', r.b25.frames],
    ]) {
      const error = (alpha) => times.reduce((s, t) => s + compareWindow([images, t], [known, t], i, alpha), 0)
      const visor = error(false)
      const upperHead = error(true)
      const edges = transitions.map((t) =>
        compareWindow([images, (t + times.length - 1) % times.length], [images, t], i, true),
      )
      if (route === 'B2.5') {
        assert.equal(visor, 0, action)
        assert.equal(upperHead, 0, action)
        assert.ok(
          edges.every((v) => v === 6),
          action,
        )
      }
      windows.push({ action, route, visor, upperHead, alphaEdges: edges.join('/') })
    }
    for (const [route, frames] of [
      ['B2.4', old.auto],
      ['relaxed', trial.auto],
      ['all', trial.candidate],
      ['B2.5', r.b25.frames],
    ]) {
      const m = measure(frames, i)
      rows.push({
        action,
        route,
        detected: r.recovery.detected.length,
        B2reason: r.recovery.reason,
        B25status: r.review.events.map((e) => e.status).join('/'),
        ...m,
        edges: m.edges.join('/'),
        errors: mismatch(frames, ref),
      })
    }
  }
console.log(
  'Edges are entries/exits. Normal uses the common pairs. Errors sum whole-image RGBA mismatches vs the same deformed poses projected with clean motion.',
)
console.table(rows)
console.log(
  'Known torso motion: summed visor RGBA / upper-head alpha errors across 24 poses, then upper-head entry / exit changes.',
)
console.table(windows)
const validation = []
for (const [name, input] of [
  ['squash', await squashInput()],
  ['skin', await heldOut()],
]) {
  const r = await compare({
    ...options,
    ...(input.file
      ? { model: 'glb', action: 'motion', file: input.file, frames: 36 }
      : { model: 'morph', action: 'squash' }),
  })
  const ref = referenceImages(input, input.clean)
  const bypass = variants(input, relaxed(input))
  assert.deepEqual(r.recovery.detected, input.hits)
  assert.equal(mismatch(r.candidate.frames, bypass.candidate), 0)
  const row = { name, decision: r.review.events[0].status }
  for (const [route, images] of [
    ['B2.4', r.b24.frames],
    ['relaxed', bypass.auto],
    ['all', bypass.candidate],
    ['B2.5', r.b25.frames],
  ]) {
    row[route] = mismatch(images, ref) + ' / ' + mismatch(images, ref, input.hits)
  }
  validation.push(row)
}
console.log('Whole-image RGBA mismatches: all poses / isolated poses')
console.table(validation)

if (process.argv.includes('--full')) {
  const shifted = []
  for (let start = 0; start < 24; start++) {
    const i = prepare(await stressInput({ hits: pairs[1].union, start }))
    const p = proposeBursts(i.cache, i.camera, i.n, i.fit, i.recovery)
    assert.equal(p.event.status, 'auto')
    assert.equal(p.event.runs.length, 2)
    const next = renderB2(p.samples, i.n)
    const m = score(next, i)
    assert.equal(m.normal, 0)
    assert.deepEqual(m.switches, score(visorReference(i), i).switches)
    shifted.push(m.all)
  }
  console.log(
    '24 starts matched known visor changes. Mean range:',
    Math.min(...shifted),
    Math.max(...shifted),
  )
  let checks = 0
  for (const frames of [12, 24, 36, 48, 60])
    for (const size of [32, 48, 64, 96]) {
      for (const action of ['split6', 'bursts', 'hold6', 'hold']) {
        const label = [action, frames, size].join('/')
        const r = await compare({ ...options, frames, size, action })
        assert.deepEqual(r.recovery.detected, r.diagnostic.hits, label)
        assert.equal(r.b25.visor.normal, 0, label)
        if (action.endsWith('6')) assert.equal(r.b24, r.b25, label)
        else {
          assert.equal(r.review.scope, 'loop', label)
          assert.equal(r.review.events[0].status, 'auto', label)
          assert.equal(r.review.events[0].runs.length, runs(r.diagnostic.hits, frames).length)
          assert.ok(r.b25.visor.mean < r.b24.visor.mean, label)
        }
        checks++
      }
    }
  console.log('Verified workbench combinations:', checks)
}
