// Compare two complete offline builds. All clip addresses must still agree.
// Colour differences are measured on the delivered bytes, without fitting.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { format } from '../src/settings.js'

const roots = process.argv.slice(2)
if (roots.length !== 2) throw Error('node tests/compare-library.js <before/generated> <after/generated>')
const load = (name) => roots.map((dir) => JSON.parse(readFileSync(join(dir, name))))
const [before, after] = load('public/library/index.json')
assert.deepEqual(before, after, 'different cameras, sources or clip boundaries')
const reports = load('reports/production.json')
const { size, frames } = format

// A one-unit shade difference makes two poses count as distinct. Locate
// the affected pairs and measure the former or newly introduced difference.
function comparePairs(a, b, clip) {
  function difference(pixels, first, second) {
    let count = 0,
      max = 0,
      x,
      y
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const row = ((clip * size + j) * frames * size + i) * 4
        const u = row + first * size * 4,
          v = row + second * size * 4
        let delta = 0
        for (let c = 0; c < 4; c++) delta = Math.max(delta, Math.abs(pixels[u + c] - pixels[v + c]))
        if (delta) count++
        if (delta > max) {
          max = delta
          x = i
          y = j
        }
      }
    }
    return { count, max, x, y }
  }
  const pairs = []
  for (let i = 0; i < frames; i++) {
    for (let j = i + 1; j < frames; j++) {
      const from = difference(a, i, j),
        to = difference(b, i, j)
      if (!!from.count !== !!to.count) pairs.push({ frames: [i + 1, j + 1], from, to })
    }
  }
  return pairs
}

const rows = []
for (const [i, entry] of before.entries()) {
  const { id, clips } = entry
  const metrics = reports.map((r) => {
    assert.equal(r[i].id, id)
    assert.deepEqual(
      r[i].metrics.map((m) => m.name),
      clips.map((c) => c.name),
    )
    return r[i].metrics
  })
  const [a, b] = roots.map((dir) => {
    const { data, width, height, channels } = decode(readFileSync(join(dir, 'public/library', id + '.png')))
    assert.deepEqual([width, height, channels], [size * frames, size * clips.length, 4])
    return data
  })
  const stride = 4 * size * size * frames
  for (const [index, { name }] of clips.entries()) {
    const [u, v] = metrics.map((m) => m[index])
    const row = { id, name, foreground: 0, changed: 0, strong: 0, unique: [u.unique, v.unique] }
    assert.equal(u.detection, v.detection, id + ' ' + name)
    assert.deepEqual(u.review, v.review, id + ' ' + name)
    if (u.unique !== v.unique) row.pairs = comparePairs(a, b, index)
    for (let k = index * stride; k < (index + 1) * stride; k += 4) {
      if (a[k + 3] !== b[k + 3]) throw Error('alpha ' + id + ' ' + name + ' @ byte ' + k)
      if (a[k + 3]) row.foreground++
      const delta = Math.max(
        Math.abs(a[k] - b[k]),
        Math.abs(a[k + 1] - b[k + 1]),
        Math.abs(a[k + 2] - b[k + 2]),
      )
      if (delta) row.changed++
      if (delta >= 48) row.strong++
    }
    rows.push(row)
  }
}
const changes = rows.filter((r) => r.changed)
const sum = (key) => rows.reduce((s, row) => s + row[key], 0)
console.log(
  JSON.stringify({
    entries: before.length,
    clips: rows.length,
    frames: rows.length * frames,
    changedEntries: new Set(changes.map((r) => r.id)).size,
    changedClips: changes.length,
    foreground: sum('foreground'),
    changed: sum('changed'),
    strong: sum('strong'),
    uniqueChanges: rows.filter((r) => r.unique[0] !== r.unique[1]),
    changes,
  }),
)
