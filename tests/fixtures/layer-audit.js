// Independent readback for default three-level redraw jobs with compare enabled.
// A directory can contain one or several actors. No source models required.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readActionSet, readActionData } from './read-action-set.js'

const read = (p) => JSON.parse(readFileSync(p))
const roots = process.argv.slice(2)
assert.ok(roots.length, '传入一个或多个分层重画输出目录')
const summary = {
  actors: 0,
  clips: 0,
  frames: 0,
  allLevels: 0,
  sameFamily: 0,
  fourEach: 0,
  marked: 0,
  edges: 0,
  shared: 0,
  probes: 0,
}
const measures = {}
const timing = (m) => JSON.stringify(m, (k, v) => (k === 'cells' ? undefined : v))
for (const root of roots) {
  const report = read(join(root, 'stats.json'))
  assert.ok(report.layers && !report.ramps && report.compare, '本检查使用内置三档色阶及同期对照')
  const html = readFileSync(join(root, 'review.html'), 'utf8')
  const { gallery, palette } = JSON.parse(html.match(/const \{ palette, gallery \} = (\{.*\})\n/)[1])
  assert.deepEqual(palette, report.palette)
  const colors = palette.map((c) => Buffer.from(c.slice(1) + 'ff', 'hex').readUInt32LE(0))
  assert.equal(colors.length, 64)
  for (const { id, clips } of report.actors) {
    const { packs } = gallery.find((a) => a.id === id)
    const sets = {}
    for (const [key, { manifest, src }] of Object.entries(packs)) {
      const png = Buffer.from(src.split(',')[1], 'base64')
      assert.equal(timing(manifest), timing(packs.joint.manifest))
      if (key === 'base' || key === 'prior') sets[key] = readActionData(manifest, png)
      else {
        const path = key === 'joint' ? join(root, id, 'game') : join(root, id, 'layers', key)
        sets[key] = readActionSet(path)
        assert.deepEqual(sets[key].manifest, manifest)
        assert.deepEqual(png, readFileSync(join(path, 'atlas.png')))
      }
    }
    summary.actors++
    for (const { action, direction, structure, metrics, shared } of clips) {
      summary.clips++
      summary.edges += structure.edges
      summary.shared += shared
      summary.probes += metrics.joint.probes
      for (const k of ['prior', 'tones', 'joint']) {
        const sums = (measures[k] ??= { contrast: 0, turns: 0, switches: 0, dots: 0 })
        sums.contrast += structure.contrast[k]
        for (const name of ['turns', 'switches', 'dots']) sums[name] += metrics[k][name]
      }
      let marked = 0
      assert.equal(structure.frames.length, sets.joint.action(action).frames.length)
      for (const [i, expected] of structure.frames.entries()) {
        const get = (k) => {
          const s = sets[k],
            b = s.pixels(s.action(action).frames[i], direction)
          assert.ok(b.some(Boolean), id + ' ' + action + ' ' + k)
          return (q) => b.readUInt32LE(4 * q)
        }
        get('base')
        get('prior')
        const [shape, flat, light, tones, game] = ['geometry', 'flat', 'light', 'tones', 'joint'].map(get)
        const counts = [0, 0, 0],
          families = new Map()
        for (let q = 0; q < sets.joint.manifest.size ** 2; q++) {
          const g = shape(q),
            f = flat(q),
            l = light(q),
            t = tones(q),
            p = game(q)
          assert.equal(g >>> 24, f >>> 24)
          assert.equal(g >>> 24, l >>> 24)
          assert.equal(t >>> 24, p >>> 24)
          if (!g) {
            assert.equal(p, t)
            assert.ok(!p || p === colors[0])
            continue
          }
          const level = [0xff414141, 0xff969696, 0xffeaeaea].indexOf(l)
          assert.ok(level >= 0)
          const middle = colors.indexOf(f)
          assert.equal(middle % 3, 2)
          assert.equal(t, colors[middle + level - 1])
          if (t !== p) {
            assert.equal(g, 0xff463429)
            assert.ok(p === colors[0] || (level > 0 && p === colors[middle + level - 2]))
            marked++
            continue
          }
          counts[level]++
          if (!families.has(f)) families.set(f, [0, 0, 0])
          families.get(f)[level]++
        }
        const strongest = Math.max(0, ...Array.from(families.values(), (v) => Math.min(...v)))
        assert.deepEqual({ counts, strongest }, expected)
        summary.frames++
        if (!counts.includes(0)) summary.allLevels++
        if (strongest > 0) summary.sameFamily++
        if (strongest >= 4) summary.fourEach++
      }
      assert.equal(marked, structure.marked)
      summary.marked += marked
    }
  }
}
console.log(JSON.stringify({ summary, measures }, null, 2))
