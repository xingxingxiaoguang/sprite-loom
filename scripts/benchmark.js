import { compare } from '../src/bake.js'

const frames = Number(process.argv[2] || 24)
if (!Number.isSafeInteger(frames) || frames < 2 || frames > 60) throw new Error('帧数范围为 2 到 60')
const options = { size: 64, frames, outline: true, compensate: true, optimize: true, strength: 60 }
const rows = []
for (const [model, action] of [
  ['sprout', 'motion'],
  ['morph', 'motion'],
  ['airship', 'motion'],
  ['sprout', 'drift'],
  ['sprout', 'turn'],
]) {
  const r = await compare({ ...options, model, action })
  const row = {
    model,
    action,
    frames,
    B1_groups: r.groups,
    B2_groups: r.recovery.groups,
    detected: r.recovery.detected.length,
    C_groups: r.controlGroups,
  }
  for (const k of ['a', 'b1', 'b2', 'b24', 'b25', 'c'])
    row[k === 'b25' ? 'B2.5' : k === 'b24' ? 'B2.4' : k.toUpperCase()] = r[k].mean.toFixed(2)
  rows.push(row)
  if (model === 'sprout' && action === 'motion') {
    // Separate color diagnostic on the visor. No crop or per-model label
    // participates in detection, rendering, or the silhouette score.
    const visor = { model, action: 'visor RGBA', frames }
    for (const k of ['a', 'b1', 'b2', 'b24', 'b25', 'c']) {
      const image = r[k].frames
      const get = (i, x, y) => image[i].pixels[(y + r.offsets[i].y) * r.n + x + r.offsets[i].x]
      let changes = 0
      for (let i = 0; i < frames; i++) {
        const j = (i + frames - 1) % frames
        for (let y = 20; y <= 30; y++)
          for (let x = 13; x <= 35; x++) changes += Number(get(i, x, y) !== get(j, x, y))
      }
      visor[k === 'b25' ? 'B2.5' : k === 'b24' ? 'B2.4' : k.toUpperCase()] = (changes / frames).toFixed(2)
    }
    rows.push(visor)
  }
}
console.table(rows)
