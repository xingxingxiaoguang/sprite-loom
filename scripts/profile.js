import { compare } from '../src/bake.js'

// Count only distinct retained typed array backing stores for output frames.
// Does not estimate transient geometry, JS overhead or a worker's peak.
function buffers(stream) {
  return new Set(
    stream.frames.flatMap((frame) =>
      Object.values(frame)
        .filter(ArrayBuffer.isView)
        .map((a) => a.buffer),
    ),
  )
}
const median = (values) => Math.round(values.sort((a, b) => a - b)[values.length >> 1])
const mib = (bytes) => (bytes / 1048576).toFixed(2)
const rows = []
for (const frames of [24, 60]) {
  for (const action of ['motion', 'pulse', 'seam', 'bursts', 'hold']) {
    const options = { model: 'sprout', action, size: 64, frames, outline: false }
    const elapsed = [],
      recovery = [],
      continuity = [],
      burst = []
    await compare(options)
    let r
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      r = await compare(options)
      elapsed.push(performance.now() - start)
      recovery.push(r.recovery.elapsedMs)
      continuity.push(r.continuityMs)
      burst.push(r.bursts.elapsedMs)
    }
    const before = buffers(r.b1)
    const extra = [...buffers(r.b2)].filter((b) => !before.has(b)).reduce((s, b) => s + b.byteLength, 0)
    const b2Buffers = buffers(r.b2)
    const newFrames = [...buffers(r.candidate ?? r.b24)]
      .filter((b) => !b2Buffers.has(b))
      .reduce((s, b) => s + b.byteLength, 0)
    rows.push({
      action,
      frames,
      totalMs: median(elapsed),
      B2Ms: median(recovery),
      B24Ms: median(continuity),
      B24frameMiB: mib(r.review?.scope === 'loop' ? 0 : newFrames),
      B25Ms: median(burst),
      B25frameMiB: mib(r.review?.scope === 'loop' ? newFrames : 0),
      vertexMiB: mib(r.bytes),
      B2extraFrameMiB: mib(extra),
    })
  }
}
console.table(rows)
console.log('Whole Node process peak RSS (MiB)', mib(process.resourceUsage().maxRSS * 1024))
