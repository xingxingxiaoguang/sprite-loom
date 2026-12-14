import assert from 'node:assert/strict'
import { baseline, stressInput, score, renderB2, visorReference } from './stress-case.js'
import { recover } from '../src/recovery.js'
import { compare } from '../src/bake.js'

const input = await stressInput()
const { cache, camera, n } = input
const { fit, samples, b1, hybrid } = baseline(input)
const result = recover(cache, camera, n, fit, samples, { prototype: true })
const prototype = renderB2(result.samples, n)
function fixedRow(method, images) {
  const { switches, all, normal, pairs, seam } = score(images, input)
  return {
    method,
    all: all.toFixed(2),
    normal: normal.toFixed(2),
    pairs,
    enter: switches[8],
    exit: switches[9],
    seam,
  }
}
const rows = [fixedRow('B1', b1), fixedRow('B1+temporal', hybrid), fixedRow('prototype', prototype)]
assert.deepEqual(result.info.detected, [8])
assert.deepEqual(prototype[8].pixels, b1[8].pixels)
assert.deepEqual(
  rows.map((m) => [m.all, m.normal, m.pairs]),
  [
    ['39.42', '38.27', 22],
    ['38.50', '37.27', 22],
    ['3.33', '0.00', 22],
  ],
)
console.log('Exact reference replay passed. Frame 9 is identical to B1.')

const demo = await compare({ model: 'sprout', action: 'pulse', size: n, frames: 24, outline: false })
for (const [i, f] of b1.entries()) {
  assert.deepEqual(f.pixels, demo.b1.frames[i].pixels)
  assert.deepEqual(prototype[i].pixels, demo.b2.frames[i].pixels)
}
console.table([
  ...rows,
  fixedRow('A', demo.a.frames),
  fixedRow('B2', demo.b2.frames),
  fixedRow('B2.4', demo.b24.frames),
  fixedRow('B2.5', demo.b25.frames),
  fixedRow('C', demo.c.frames),
])
console.log(
  'Detected (one-based)',
  demo.recovery.detected.map((i) => i + 1),
)

// Independent check of the remaining discontinuity. Compare against the
// expected visor at this same instant, not the previous or next expression.
const reference = visorReference(input)
console.log('Known torso translation in visor only')
console.table([fixedRow('reference', reference)])
console.log('Frame 9 visor RGBA errors vs same-pose projection')
console.table(
  ['a', 'b1', 'b2', 'b24', 'b25', 'c'].map((key) => {
    let errors = 0
    const { x: dx, y: dy } = input.offsets[8]
    for (let y = 20; y <= 30; y++)
      for (let x = 13; x <= 35; x++) {
        const i = (y + dy) * n + x + dx
        errors += Number(demo[key].frames[8].pixels[i] !== reference[8].pixels[i])
      }
    return { method: key === 'b25' ? 'B2.5' : key === 'b24' ? 'B2.4' : key.toUpperCase(), errors }
  }),
)
if (process.argv.includes('--full')) {
  const cases = [
    ['head x3', { hits: [8, 9, 10] }],
    ['cheek', { scope: 'cheek' }],
    ['cheek x3', { hits: [8, 9, 10], scope: 'cheek' }],
    ['first', { hits: [0] }],
    ['seam', { hits: [23, 0, 1] }],
    ['holdout', { frames: 36, hits: [31, 32], amount: 0.007, scope: 'cheek' }],
    ['long seam', { frames: 60, hits: [57, 58, 59, 0, 1] }],
    ['frequent', { hits: [0, 2, 4, 6, 8, 10, 12, 14] }],
    ...Array.from({ length: 24 }, (_, start) => ['start ' + (start + 1), { hits: [8, 9, 10], start }]),
  ]
  const table = []
  for (const [name, params] of cases) {
    const test = await stressInput(params)
    const { fit, samples, b1, hybrid } = baseline(test)
    const start = performance.now()
    const { info, samples: recovered } = recover(test.cache, test.camera, test.n, fit, samples)
    const b2 = renderB2(recovered, test.n)
    const ms = performance.now() - start
    assert.deepEqual(
      info.detected,
      test.hits.slice().sort((a, b) => a - b),
    )
    for (const t of test.hits) assert.deepEqual(b2[t].pixels, b1[t].pixels)
    const before = score(b1, test),
      after = score(b2, test)
    if (name === 'frequent') {
      assert.equal(info.reason, 'sustained')
      assert.equal(recovered, samples)
    } else {
      assert.equal(info.reason, 'isolated')
      assert.equal(after.normal, 0)
      assert.ok(after.all < before.all)
    }
    const pair = (m) => m.all.toFixed(2) + ' / ' + m.normal.toFixed(2)
    table.push({
      name,
      frames: b2.length,
      hits: info.detected.map((t) => t + 1).join(','),
      reason: info.reason,
      B1: pair(before),
      hybrid: pair(score(hybrid, test)),
      B2: pair(after),
      pairs: after.pairs,
      seam: before.seam + ' / ' + after.seam,
      ms: Math.round(ms),
    })
  }
  console.log('Scores = all / normal. Seam = B1 / B2. ms = detection, recovery and painting.')
  console.table(table)
}

if (process.argv.includes('--matrix')) {
  let count = 0
  for (const action of ['pulse', 'cheek', 'seam']) {
    for (const frames of [12, 24, 36, 48, 60]) {
      for (const size of [32, 48, 64, 96]) {
        const r = await compare({ model: 'sprout', action, frames, size, outline: false, control: false })
        const label = [action, frames, size].join('/')
        assert.equal(r.recovery.reason, 'isolated', label)
        assert.deepEqual(
          r.recovery.detected,
          r.diagnostic.hits.slice().sort((a, b) => a - b),
          label,
        )
        assert.equal(r.b2.visor.normal, 0, label)
        assert.equal(r.b24.visor.normal, 0, label)
        assert.equal(r.b25, r.b24, label)
        assert.ok(
          r.review.events.every((e) => e.status === 'auto'),
          label,
        )
        for (let t = 0; t < frames; t++)
          if (!r.diagnostic.hits.includes(t))
            assert.deepEqual(r.b24.frames[t].pixels, r.b2.frames[t].pixels, label)
        assert.ok(
          r.b24.visor.mean <= r.b2.visor.mean,
          label + ': ' + r.b24.visor.mean + ' vs ' + r.b2.visor.mean,
        )
        assert.ok(r.b2.visor.mean < r.b1.visor.mean, label)
        for (const t of r.diagnostic.hits)
          assert.deepEqual(r.b2.frames[t].pixels, r.b1.frames[t].pixels, label)
        count++
      }
    }
  }
  console.log('All workbench stress combinations passed:', count)
}
