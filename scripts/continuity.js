import assert from 'node:assert/strict'
import { baseline, stressInput, renderB2, score, visorReference, compareWindow } from './stress-case.js'
import { recover } from '../src/recovery.js'
import { proposeContinuity } from '../src/continuity.js'

const cases = [
  ['fixed', {}],
  ['cheek', { scope: 'cheek', hits: [8, 9, 10] }],
  ['first', { hits: [0] }],
  ['seam', { hits: [23, 0, 1] }],
  ['holdout', { frames: 36, scope: 'cheek', hits: [31, 32], amount: 0.007 }],
  ['long seam', { frames: 60, hits: [57, 58, 59, 0, 1] }],
  ['review', { hits: [4, 14, 15, 16], amplitudes: { 14: 0.05, 15: 0.05, 16: 0.05 } }],
  ['sustained', { hits: [1, 2, 3, 4, 5, 6, 7] }],
]
if (process.argv.includes('--full'))
  for (let start = 0; start < 24; start++) cases.push(['start ' + (start + 1), { start, hits: [8, 9, 10] }])
const rows = []
for (const [name, params] of cases) {
  const input = await stressInput(params)
  const { cache, camera, n, hits } = input
  const { fit, samples } = baseline(input)
  const recovery = recover(cache, camera, n, fit, samples)
  const out = proposeContinuity(cache, camera, n, fit, recovery)
  const reference = visorReference(input)
  const b2 = renderB2(recovery.samples, n),
    candidate = renderB2(out.samples, n)
  const take = new Set(out.events.filter((e) => e.status === 'auto').flatMap((e) => e.frames))
  const auto = b2.map((f, i) => (take.has(i + 1) ? candidate[i] : f))
  const error = (images, alpha = false) =>
    hits.reduce((s, i) => s + compareWindow([images, i], [reference, i], input, alpha), 0)
  const measure = (images) => [error(images), error(images, true)].join('/')
  const m = score(auto, input),
    c = score(candidate, input)
  rows.push({
    name,
    status: out.events.map((e) => e.status).join('+'),
    B2: measure(b2),
    auto: measure(auto),
    candidate: measure(candidate),
    before: score(b2, input).all.toFixed(2),
    after: m.all.toFixed(2),
    accepted: c.all.toFixed(2),
    normal: m.normal,
    seam: m.seam,
  })
  for (let t = 0; t < b2.length; t++) if (!hits.includes(t)) assert.equal(out.samples[t], recovery.samples[t])
  if (name === 'fixed') {
    const switches = (images) => [8, 9].map((t) => compareWindow([images, t - 1], [images, t], input, true))
    console.log('Head alpha switches B2, B2.4, reference', switches(b2), switches(auto), switches(reference))
    assert.deepEqual(switches(b2), [27, 27])
    assert.deepEqual(switches(auto), [6, 6])
    assert.deepEqual(switches(auto), switches(reference))
    assert.deepEqual(m.switches.slice(8, 10), [7, 7])
    assert.equal(error(b2), 43)
    assert.equal(error(auto), 0)
  }
  if (name === 'sustained') assert.equal(out.samples, recovery.samples)
  else {
    assert.equal(m.normal, 0)
    assert.ok(error(auto) <= error(b2), name)
    assert.ok(error(candidate) <= error(auto), name)
    if (name === 'holdout' || name === 'review') assert.ok(error(candidate) < error(b2))
  }
}
console.log('Errors on isolated poses: visor RGBA / upper-head alpha. Averages: full loop visor RGBA.')
console.table(rows)
