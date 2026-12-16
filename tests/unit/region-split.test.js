import { paletteVotes, supportAudit } from '../fixtures/region-palette.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { rgb444, splitChart, unanimousPalette } from '../fixtures/region-split.js'

function partition(colors, stride = colors.length, light = (c, b) => c) {
  const stats = { leaves: 0, leafError: 0, centerError: 0 }
  const sample = { shadeAt: (q, b) => light(colors[q], b) }
  const split = splitChart({ raw: colors, sample, stride, stats, absolute: (q) => q })
  split.partition(
    colors.map((_, i) => i),
    colors.length,
  )
  const lookup = (a) => Array.from(a, (k) => k - 1)
  return { stats, center: lookup(split.center), small: lookup(split.small) }
}
test('choose a real central swatch then split by worst lighting band', () => {
  const { center, small, stats } = partition([8, 14, 20], 3, (c, b) => (b === 3 ? Math.floor(1.5 * c) : c))
  assert.deepEqual(center, [1, 1, 1])
  assert.deepEqual(small, [0, 1, 2])
  assert.equal(stats.centerError, 9)
  assert.equal(stats.leafError, 0)
})
test('a split cannot connect same-colored islands through the opposite half', () => {
  const { small } = partition([2, 31, 2, 3, 29, 3], 3)
  assert.deepEqual(small, [0, 1, 2, 0, 1, 2])
})
test('minimax ties prefer least squared error then earliest coordinate', () => {
  const { center } = partition([2, 6, 6, 2, 6])
  assert.deepEqual(center, [1, 1, 1, 1, 1])
})
test('all leaves bound four-band error and reference their own texture even after recursive splits', () => {
  const colors = Array.from({ length: 1024 }, (_, i) => (i * 13 + (i >> 3)) % 146)
  const light = (c, b) => c + ((c * b) >> 3)
  const { small, stats } = partition(colors, 32, light)
  assert.ok(stats.leaves > 10)
  for (const [i, j] of small.entries()) {
    assert.ok(j >= 0 && j < colors.length)
    assert.equal(small[j], j)
    for (let b = 0; b < 4; b++) assert.ok(Math.abs(light(colors[i], b) - light(colors[j], b)) <= 8)
  }
})
test('4-bit control cannot take two steps from an input difference below 18', () => {
  for (let a = 0; a < 256; a++)
    for (let b = a; b < Math.min(a + 18, 256); b++) {
      const snap = (k) => rgb444(0xff000000 + k) & 255
      assert.ok(snap(b) - snap(a) <= 17)
      assert.ok(Math.abs(snap(a) - a) <= 8)
    }
})

test('one conflicting or unchanged occurrence preserves a color across the whole asset', () => {
  const make = (a, b) => ({ base: Uint32Array.from(a), small: Uint32Array.from(b) })
  const one = make([20, 31, 42, 55], [25, 36, 40, 60])
  const two = make([20, 31, 42], [21, 31, 40])
  const apply = unanimousPalette([{ rows: [one] }, { rows: [two] }])
  assert.deepEqual([...apply(one)], [20, 31, 40, 60])
  assert.deepEqual([...apply(two)], [20, 31, 40])
  assert.deepEqual([...apply(make([42, 55, 80], [39, 60, 81]))], [42, 60, 80])
})

test('frequent original anchors must occur in every lit chart of a merged color', () => {
  const make = (values, z) => ({ base: Uint32Array.from(values), support: new Map(z.map((k, i) => [i, k])) })
  const a = make([20, 20, 20, 22, 24, 25, 26, 31], [[1], [1], [2], [2], [1, 2], [1, 3], null, [2]])
  const pick = paletteVotes([a])
  const merge = pick(true)
  assert.deepEqual([...merge(a)], [20, 20, 20, 20, 20, 25, 26, 31])
  assert.deepEqual([...pick(false)(a)], [20, 20, 20, 20, 20, 20, 20, 31])
  assert.deepEqual([...merge(make([22, 24, 26], [[4], [1], [1]]))], [22, 20, 26])
})

test('support audit distinguishes lit batches, charts and regions across every occurrence', () => {
  const z = 0x4000000
  const f = {
    base: [1, 2, 3, 4, 5, 6, 7, 7],
    litBatch: [4, 4, 4, 4, 8, 0, 4, 8],
    support: new Map([
      [0, [z]],
      [1, [z]],
      [2, [z + 4]],
      [3, [2 * z]],
      [4, [3 * z]],
      [6, [z]],
      [7, [3 * z]],
    ]),
    target: [1, 1, 1, 1, 1, 1, 1, 1],
  }
  assert.deepEqual(supportAudit([f])([f], 'target'), {
    unknown: 1,
    unsupported: 3,
    batchOnly: 1,
    chartOnly: 1,
    region: 1,
  })
})

test('batch palette intersects every winning material and band, including missing evidence', () => {
  const a = { base: Uint32Array.of(20, 20, 20, 22, 23, 24, 25, 26), litBatch: [4, 4, 8, 4, 5, 8, 0, 4] }
  const b = { base: Uint32Array.of(22, 26), litBatch: [8, 12] }
  const paint = paletteVotes([a, b], 'batch')(true)
  assert.deepEqual([...paint(a)], [20, 20, 20, 20, 23, 20, 25, 26])
  assert.deepEqual([...paint(b)], [20, 26])
  assert.deepEqual([...paint({ base: Uint32Array.of(22, 22, 22), litBatch: [5, 0, 8] })], [22, 22, 20])
})
