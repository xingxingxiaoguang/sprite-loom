import { centerFirst, primitiveMap, colorDistance, colorVote } from '../../src/pipeline/render/resolve.js'
import { surfaceSamples } from '../../src/pipeline/render/surface-samples.js'
import { regionAtlas } from './region-atlas.js'

// Replay identical depth-tested slots and primitive ownership at the exact
// production density. The alternate vote cannot add coverage or a light band.
export function regionEvidence(cache, camera, n, refine) {
  const start = performance.now()
  const atlas = regionAtlas(cache, refine)
  const mapMs = performance.now() - start
  const { primitive, textured } = primitiveMap(cache)
  const orders = new Map([4, 8, 16].map((s) => [s, centerFirst(n, s)]))
  const raw = new Uint32Array(256),
    mapped = new Uint32Array(256),
    bands = new Uint8Array(256)
  const zones = refine ? new Float64Array(256) : null
  const alternatives = refine ? ['center', 'small'].map((key) => ({ key, colors: new Uint32Array(256) })) : []
  const choose = colorVote(256),
    indices = Uint16Array.from({ length: 256 }, (_, i) => i)
  function collect(t, views, observe) {
    const { automatic, refined, details, grid } = views
    const { sampleAt, materialAt } = surfaceSamples(cache, views)
    const cells = new Map(),
      edits = { post: [], pre: [] }
    const support = refine ? new Map() : undefined
    const litBatch = refine ? new Uint32Array(n * n) : undefined
    const skips = { ambiguous: 0, light: 0, distance: 0 }
    for (const { key } of alternatives) {
      edits[key] = []
      skips[key] = 0
    }
    function votes(q, s, id) {
      const stride = n * s,
        buffer = s === 4 ? grid : details[s]
      const start = (Math.floor(q / n) * stride + (q % n)) * s
      let hits = 0
      for (const offset of orders.get(s)) {
        const k = start + offset,
          face = buffer.faces[k]
        if (primitive[face] !== id) continue
        const { weights, band } = sampleAt(face, s, k % stride, Math.floor(k / stride))
        const { batch, uv } = materialAt(face)
        const texel = batch.sample.texel(...uv, ...weights)
        const rep = atlas.representative(face, texel)
        if (batch.sample.shadeAt(texel, band) !== buffer.rgba[k]) throw Error('原贴图采样不一致')
        raw[hits] = buffer.rgba[k]
        mapped[hits] = batch.sample.shadeAt(rep, band)
        for (const { key, colors } of alternatives) {
          colors[hits] = batch.sample.shadeAt(atlas.representative(face, texel, key), band)
        }
        if (refine) {
          const zone = atlas.representative(face, texel, 'zone')
          zones[hits] = zone ? zone * 4 + band : 0
        }
        bands[hits++] = band
      }
      return hits
    }
    for (let q = 0; q < n * n; q++) {
      const id = primitive[automatic.face[q]]
      if (automatic.cover[q] < 0.5 || !textured[id]) continue
      const s = refined?.[q] || 4
      const hits = votes(q, s, id) || (s !== 4 ? votes(q, 4, id) : 0)
      const base = automatic.color[q]
      if (!hits || choose(raw, indices, hits) !== base) throw Error('原票重放与基线不符')
      observe?.(raw, mapped, bands, hits)
      const first = raw.indexOf(base)
      const band = bands[first],
        post = mapped[first]
      let ambiguous = false
      if (refine) litBatch[q] = id * 4 + band
      for (let i = 0; i < hits; i++) {
        if (refine && raw[i] === base && bands[i] !== band) litBatch[q] = 0
        if (raw[i] === base && (mapped[i] !== post || bands[i] !== band)) ambiguous = true
      }
      if (ambiguous) {
        skips.ambiguous++
        continue
      }
      const pre = choose(mapped, indices, hits)
      let light = false
      for (let i = 0; i < hits; i++) if (mapped[i] === pre && bands[i] !== band) light = true
      if (light) {
        skips.light++
        continue
      }
      if (colorDistance(base, post) > 24 || colorDistance(base, pre) > 24) {
        skips.distance++
        continue
      }
      if (base !== post) edits.post.push([q, post])
      if (base !== pre) edits.pre.push([q, pre])
      if (refine) {
        const keys = new Set()
        for (let i = 0; i < hits; i++) if (raw[i] === base) keys.add(zones[i])
        if (!keys.has(0)) support.set(q, keys)
      }
      for (const { key, colors } of alternatives) {
        const c = colors[first]
        let unique = true
        for (let i = 0; i < hits; i++) if (raw[i] === base && colors[i] !== c) unique = false
        if (!unique || colorDistance(c, base) > 24) skips[key]++
        else if (c !== base) edits[key].push([q, c])
      }
      if (base !== post || base !== pre) cells.set(q, { band, post, pre })
    }
    return { cells, edits, skips, support, litBatch }
  }
  return Object.assign(collect, { stats: atlas.stats, mapMs })
}
