// npm run library -- [model-id ...] renders the same comparisons as the UI.
// Atlas row = clip index, column = frame index. Stage results independently
// so a partial run cannot pair a previous manifest with new atlas pixels.
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import * as T from 'three'
import { encode, decode } from 'fast-png'
import { readGLB } from '../../src/scene.js'
import { bake } from '../../src/bake.js'

import { catalog, library as dir, reports } from './paths.js'
const size = 64,
  frames = 24
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const styles = {
  人形: [-0.77, 0.09],
  亡灵: [-0.74, 0.1],
  四足: [-1.07, 0.14],
  地行怪: [-0.68, 0.16],
  飞行生物: [-0.67, 0.18],
  机甲: [-0.8, 0.16],
  飞船: [-0.74, 0.56],
}
const labels = {
  Idle: '待机',
  Idle_2: '待机变式',
  Walk: '行走',
  Walking_A: '行走',
  Run: '跑步',
  Running_A: '跑步',
  Run_Back: '倒跑',
  Unarmed_Melee_Attack_Punch_A: '出拳',
  Unarmed_Melee_Attack_Kick: '踢击',
  Jump_Full_Short: '短跳',
  Punch_Right: '右拳',
  Kick_Left: '左踢',
  Roll: '翻滚',
  Wave: '挥手',
  Interact: '互动',
  Cheer: '欢呼',
  Dodge_Left: '侧闪',
  Spellcast_Long: '施法',
  Skeletons_Awaken_Standing: '苏醒',
  PickUp: '拾取',
  Pickup: '拾取',
  Jump: '跳跃',
  Punch: '出拳',
  Kick: '踢击',
  Victory: '胜利',
  RecieveHit: '受击',
  HitReact: '受击',
  HitRecieve: '受击',
  Gallop: '奔跑',
  Attack: '扑击',
  Attack_Headbutt: '顶撞',
  Attack_Kick: '后踢',
  Gallop_Jump: '奔跳',
  Eating: '进食',
  Idle_HitReact1: '受击',
  Duck: '蹲伏',
  Bite_Front: '扑咬',
  Dance: '舞蹈',
  Yes: '点头',
  No: '摇头',
  Hello: '招手',
  Flying_Idle: '悬停',
  Fast_Flying: '疾飞',
  Headbutt: '冲撞',
  Hover: '悬停',
  Cruise: '巡航',
  Boost: '加速',
  Bank: '倾转',
  Evade: '闪避',
}
function tag(name, ship) {
  if (ship) return '飞行'
  if (/Attack|Punch|Kick|Headbutt|Bite|Spellcast/.test(name)) return '攻击'
  if (/Hit/.test(name)) return '受击'
  if (/Walk/.test(name)) return '行走'
  if (/Run|Gallop$/.test(name)) return '跑步'
  if (/Jump/.test(name)) return '跳跃'
  if (/Flying/.test(name)) return '飞行'
  if (/^Idle/.test(name)) return '待机'
  return '其他'
}
function viewFor(role, data) {
  const [yaw, pitch] = styles[role.kind]
  const dir = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  const camera = new T.Matrix4().lookAt(dir, new T.Vector3(), new T.Vector3(0, 1, 0))
  const local = camera.clone().invert()
  const box = new T.Box3(),
    v = new T.Vector3(),
    m = new T.Matrix4(),
    mixer = new T.AnimationMixer(data.scene)
  const spans = []
  for (const clip of data.animations) {
    const action = mixer.clipAction(clip).play(),
      sample = new T.Box3()
    for (let i = 0; i < frames; i++) {
      mixer.setTime((clip.duration * i) / frames)
      data.scene.updateMatrixWorld(true)
      data.scene.traverseVisible((o) => {
        if (!o.isMesh) return
        m.multiplyMatrices(local, o.matrixWorld)
        for (let j = 0; j < o.geometry.attributes.position.count; j++) {
          o.getVertexPosition(j, v).applyMatrix4(m)
          sample.expandByPoint(v)
        }
      })
    }
    action.stop()
    const s = sample.getSize(new T.Vector3())
    spans.push(Math.max(s.x, s.y))
    box.union(sample)
  }
  const span = box.getSize(new T.Vector3())
  const extent = Math.max(span.x, span.y) * 1.12
  const offset = box.getCenter(new T.Vector3()).applyMatrix4(camera).negate().toArray()
  return { framing: { extent, offset, yaw, pitch }, spans }
}

async function render(entry, stage) {
  const file = new Uint8Array(readFileSync(dir + entry.id + '.glb')).buffer
  if (hash(new Uint8Array(file)) !== entry.hash) throw Error('Source changed: ' + entry.id)
  const data = await readGLB(file)
  const { framing, spans } = viewFor(entry, data)
  const width = size * frames,
    height = size * entry.actions.length
  const atlas = new Uint32Array(width * height),
    metrics = [],
    clips = []
  for (const [clipIndex, name] of entry.actions.entries()) {
    const settings = {
      model: 'glb',
      action: 'motion',
      file,
      frames,
      size,
      outline: false,
      clipIndex,
    }
    const r = await bake({ ...settings, framing })
    const b = r.stable
    if (r.clip !== name || !labels[name] || !(r.duration > 0)) throw Error(entry.id + ' invalid clip ' + name)
    const clip = {
      name,
      label: labels[name],
      tag: tag(name, entry.kind === '飞船'),
      duration: +r.duration.toFixed(6),
      loop:
        entry.kind === '飞船' ||
        (/^(Idle|Walking|Walk|Running|Run|Gallop$|Eating|Dance|Flying|Fast_Flying)/.test(name) &&
          !name.includes('Hit')),
    }
    clips.push(clip)
    const unique = new Set()
    let min = Infinity,
      max = 0,
      margin = size
    for (const [i, frame] of b.frames.entries()) {
      let count = 0
      const p = frame.pixels
      for (let y = 0; y < size; y++) {
        atlas.set(p.subarray(y * size, (y + 1) * size), (clipIndex * size + y) * width + i * size)
        for (let x = 0; x < size; x++)
          if (p[y * size + x]) {
            count++
            margin = Math.min(margin, x, y, size - 1 - x, size - 1 - y)
          }
      }
      min = Math.min(min, count)
      max = Math.max(max, count)
      unique.add(hash(new Uint8Array(p.buffer)))
    }
    if (!min) throw Error(entry.id + ' empty frame in ' + name)
    const m = {
      name,
      unique: unique.size,
      margin,
      min,
      max,
      span: +((spans[clipIndex] / framing.extent) * size).toFixed(2),
      oldExtent: r.auto.extent,
      oldOffset: r.auto.offset,
      coverage: +r.coverage.toFixed(4),
      raw: +r.raw.mean.toFixed(2),
      stable: +b.mean.toFixed(2),
      changedFrames: b.frames.filter((f, i) => !f.pixels.every((v, k) => v === r.raw.frames[i].pixels[k]))
        .length,
      detection: r.recovery.reason,
      review: r.review?.events.map((e) => e.status) ?? [],
    }
    metrics.push(m)
  }
  const pixels = new Uint8Array(atlas.buffer)
  const png = encode({ data: pixels, width, height, channels: 4 })
  if (hash(decode(png).data) !== hash(pixels)) throw Error(entry.id + ' PNG mismatch')
  writeFileSync(stage + '/' + entry.id + '.png', png)
  const { id, kind, theme, ratio, displayOrder, label, hash: assetHash, sourceId, url } = entry
  return {
    entry: { id, kind, theme, ratio, displayOrder, label, sourceId, assetHash, url, framing, clips },
    report: { id, rgba: hash(pixels), metrics },
  }
}
if (!isMainThread) {
  for (const e of workerData.entries) {
    const record = await render(e, workerData.stage)
    writeFileSync(workerData.stage + '/' + e.id + '.json', JSON.stringify(record))
    console.log(e.id, record.entry.clips.length)
  }
} else {
  const keys = process.argv.slice(2)
  const entries = catalog.filter((e) => !keys.length || keys.includes(e.id))
  if (keys.some((key) => !entries.find((e) => e.id === key))) throw Error('Unknown character')
  const stage = mkdtempSync(tmpdir() + '/bake-library-')
  const jobs = Math.min(4, entries.length)
  console.log(stage)
  await Promise.all(
    Array.from(
      { length: jobs },
      (_, i) =>
        new Promise((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), {
            workerData: { stage, entries: entries.filter((_, k) => k % jobs === i) },
          })
          thread.once('error', reject)
          thread.once('exit', (code) => (code ? reject(Error('Bake failed')) : resolve()))
        }),
    ),
  )
  const manifest = dir + 'index.json',
    report = reports + '/production.json'
  const previous = (path) => (keys.length && existsSync(path) ? JSON.parse(readFileSync(path)) : [])
  const old = previous(manifest),
    metrics = previous(report)
  const rows = [],
    results = []
  for (const e of catalog) {
    if (entries.includes(e)) {
      const rec = JSON.parse(readFileSync(stage + '/' + e.id + '.json'))
      rows.push(rec.entry)
      results.push(rec.report)
      writeFileSync(dir + e.id + '.png', readFileSync(stage + '/' + e.id + '.png'))
    } else if (old.some((o) => o.id === e.id)) {
      rows.push(old.find((o) => o.id === e.id))
      results.push(metrics.find((o) => o.id === e.id))
    }
  }
  mkdirSync(reports, { recursive: true })
  writeFileSync(report, JSON.stringify(results, null, 2) + '\n')
  writeFileSync(manifest, JSON.stringify(rows) + '\n')
  rmSync(stage, { recursive: true })
  console.log(
    'OK',
    rows.length,
    rows.reduce((s, e) => s + e.clips.length, 0),
  )
}
