import { format } from '../../src/settings.js'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { decode } from 'fast-png'
import { strToU8, zipSync } from 'fflate'
import { readGLB } from '../../src/inputs/glb.js'
import { bake } from '../../src/bake.js'
import { catalog, library, reports as reportDir } from './paths.js'
const entries = JSON.parse(readFileSync(library + 'index.json'))
const reports = JSON.parse(readFileSync(reportDir + '/production.json'))
assert.deepEqual(
  entries.map((e) => e.id),
  catalog.map((e) => e.id),
  'Incomplete library or changed recipe',
)
assert.equal(reports.length, catalog.length)
const hash = (b) => createHash('sha256').update(b).digest('hex')
const files = {},
  tracks = new Set()
const counts = {}
const checkFrames = process.argv.includes('--render')
const { size: n, frames: T } = format
let poses = 0
for (const [i, e] of entries.entries()) {
  const base = library + e.id
  const r = reports[i]
  assert.equal(e.id, r.id)
  assert.equal(e.assetHash, catalog[i].hash)
  assert.deepEqual(
    e.clips.map((c) => c.name),
    catalog[i].actions,
  )
  const png = readFileSync(base + '.png'),
    file = new Uint8Array(readFileSync(base + '.glb')).buffer
  assert.equal(hash(new Uint8Array(file)), e.assetHash)
  const json = readFileSync(base + '.json')
  assert.equal(hash(json), e.manifestHash)
  assert.equal(hash(png), e.atlasHash)
  const game = JSON.parse(json)
  assert.equal(game.size, n)
  assert.equal(game.image, 'atlas.png')
  assert.equal(game.actions.length, e.clips.length)
  assert.equal(game.directions.length, 1)
  assert.equal(game.pixelsPerUnit, n / e.framing.extent)
  assert.deepEqual(game.directions[0].origin, game.pivot.canvas)
  const img = decode(png)
  assert.deepEqual([img.width, img.height, img.channels], [T * n, e.clips.length * n, 4])
  assert.equal(hash(img.data), r.rgba)
  const glb = await readGLB(file)
  assert.deepEqual(
    glb.animations.map((c) => c.name),
    e.clips.map((c) => c.name),
  )
  assert.deepEqual(
    r.metrics.map((c) => c.name),
    e.clips.map((c) => c.name),
  )
  if (['人形', '机甲', '四足', '亡灵'].includes(e.kind)) {
    for (const tag of ['待机', '行走', '跑步', '攻击'])
      assert.ok(
        e.clips.some((c) => c.tag === tag),
        e.id + ' missing ' + tag,
      )
  }
  const category = (counts[e.kind] ??= { models: 0, clips: 0, lowCoverage: 0, meanCoverage: 0 })
  category.models++
  for (const [index, c] of glb.animations.entries()) {
    const key = createHash('sha256')
    for (const t of c.tracks) {
      key.update(t.name)
      key.update(t.times)
      key.update(t.values)
    }
    tracks.add(key.digest('hex'))
    const m = r.metrics[index]
    assert.ok(m.min > 0 && m.margin > 0 && m.unique > 1, e.id + ' invalid frames in ' + c.name)
    assert.equal(m.pairs, e.clips[index].loop ? T : T - 1, e.id + ' 请重新初始化动作库')
    assert.equal(e.clips[index].duration, c.duration)
    // Reconstruct in reader order from published rectangles, independently
    // of sheet packing. The bake digest was computed before packing.
    const action = game.actions[index]
    assert.equal(action.id, c.name)
    assert.equal(action.loop, e.clips[index].loop)
    assert.equal(action.durationUs, Math.round(c.duration * 1e6))
    assert.equal(action.frames.length, T)
    const pixels = createHash('sha256')
    let us = 0
    for (const [t, frame] of action.frames.entries()) {
      assert.equal(frame.sourceSeconds, (c.duration * t) / T)
      us += frame.durationUs
      assert.equal(us, Math.round((action.durationUs * (t + 1)) / T))
      const [
        {
          rect: [x, y, w, h],
          offset,
        },
      ] = frame.cells
      assert.deepEqual([x, y, w, h, offset], [t * n, index * n, n, n, [0, 0]])
      for (let j = 0; j < h; j++) {
        const k = 4 * ((y + j) * img.width + x)
        pixels.update(img.data.subarray(k, k + w * 4))
      }
    }
    assert.equal(pixels.digest('hex'), m.frameHash, e.id + '/' + c.name)
    category.clips++
    category.lowCoverage += Number(m.coverage < 0.25)
    category.meanCoverage += m.coverage
    poses += T
  }
  if (checkFrames) {
    // Re-evaluate a different clip on each rig and compare with the exported atlas.
    const clipIndex = i % e.clips.length
    const result = await bake({
      model: 'glb',
      action: 'motion',
      file,
      framing: e.framing,
      clipIndex,
      loop: e.clips[clipIndex].loop,
      size: n,
      frames: T,
      outline: false,
    })
    for (const [t, f] of result.stable.frames.entries()) {
      const px = new Uint8Array(f.pixels.buffer)
      for (let y = 0; y < n; y++) {
        const k = ((clipIndex * n + y) * img.width + t * n) * 4
        assert.deepEqual(img.data.subarray(k, k + n * 4), px.subarray(y * n * 4, (y + 1) * n * 4), e.id)
      }
    }
  }
  files[e.id + '/atlas.png'] = new Uint8Array(png)
  files[e.id + '/actions.json'] = new Uint8Array(json)
}
for (const c of Object.values(counts)) c.meanCoverage = ((c.meanCoverage / c.clips) * 100).toFixed(1) + '%'
console.table(counts)
const all = reports.flatMap((r) => r.metrics)
const spread = reports.map((r) => {
  const w = r.metrics.map((m) => m.oldExtent)
  return Math.max(...w) / Math.min(...w)
})
console.log({
  entries: entries.length,
  sources: new Set(entries.map((e) => e.sourceId)).size,
  clips: all.length,
  names: new Set(all.map((m) => m.name)).size,
  exactTrackHashes: tracks.size,
  frames: poses,
  checkedClips: checkFrames ? entries.length : 0,
  minimumMargin: Math.min(...all.map((m) => m.margin)),
  minUnique: Math.min(...all.map((m) => m.unique)),
  oldExtentOver20Percent: spread.filter((v) => v >= 1.2).length,
  under25Percent: all.filter((m) => m.coverage < 0.25).length,
  unchanged: all.filter((m) => !m.changedFrames).length,
  moreChanges: all.filter((m) => m.stable > m.raw).length,
})
if (process.argv.includes('--zip')) {
  files['index.json'] = strToU8(JSON.stringify(entries))
  files['README.txt'] = strToU8(
    `SpriteLoom · ${n} × ${n} px\n每个目录为一套角色动作。atlas.png 每行对应一个动作，${T} 列从左向右播放。actions.json 记录帧矩形、源采样秒数、逐帧显示微秒数、循环、方向、尺度与枢轴。index.json 保留素材来源。坐标和行号从 0 开始。每帧原点相同，无需逐帧裁切。\n原始模型由 Kay Lousberg 和 Quaternius 以 CC0 提供。远行者有两个额外的比例变体。飞船运动由 SpriteLoom 编排。`,
  )
  writeFileSync(reportDir + `/spriteloom-${n}.zip`, zipSync(files, { level: 1, mtime: new Date(2000, 0, 1) }))
}
