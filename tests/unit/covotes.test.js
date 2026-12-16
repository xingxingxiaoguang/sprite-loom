import test from 'node:test'
import assert from 'node:assert/strict'
import { collectPairs, joins } from '../fixtures/covotes.js'
import { mappingId, regionContrast } from '../fixtures/region-contrast.js'
const colors = (...values) => Uint32Array.from(values, (x) => 0xff000000 + x)

test('co-votes cannot cross cells, light bands, the hit count, or the probe boundary', () => {
  const p = collectPairs()
  p.record([1, 1, 2, 3, 4], [10, 10, 20, 30, 40], [2, 2, 2, 3, 2], 4)
  p.record([3], [30], [2], 1)
  const s = p.seal()
  assert.equal(
    s.each(() => {}),
    1,
  )
  assert.equal(s.paired(mappingId(2, 20), mappingId(1, 10)), true)
  assert.equal(s.paired(mappingId(3, 30), mappingId(1, 10)), false)
  assert.equal(s.has(mappingId(4, 40)), false)
  assert.throws(() => p.record([], [], [], 0), /封存/)
})
test('a co-vote with an unseen winner can veto a jump without admitting that winner', () => {
  const row = { base: colors(20), pre: colors(33) },
    clips = [{ rows: [row] }]
  const baseline = regionContrast(clips, 1)
  const p = collectPairs()
  p.record(colors(20, 10), colors(33, 15), [0, 0], 2)
  const guard = regionContrast(clips, 1, 'pre', { baseline, pairs: p.seal() })
  assert.equal(baseline.apply(row).length, 1)
  assert.equal(guard.apply(row).length, 0)
  assert.equal(guard.known(colors(10)[0], colors(15)[0]), false)
})
test('count joins on originally distinct opaque neighbors only, including losses hidden by new joins', () => {
  const row = { base: [1, 2, 3, 0], a: [1, 1, 3, 0], b: [1, 2, 1, 0] }
  assert.deepEqual(joins([row], 2, 'a', 'b'), { joined: 1, lost: 1, gained: 1 })
})
