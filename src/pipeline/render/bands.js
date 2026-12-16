import { neighbor } from '../../timing.js'

// Scan only depth winners. A span is [lane, first, end) in subpixel units.
// Adjacent lanes must overlap or touch and agree on the three sources.
// At forks, terminate the old segments instead of choosing one continuation.
export function findBands({ faces, tags }, n, d) {
  const w = n * d,
    bands = []
  for (const axis of ['x', 'y']) {
    const step = axis === 'x' ? 1 : w,
      across = axis === 'x' ? w : 1
    let previous = []
    for (let lane = 0; lane < w; lane++) {
      const current = []
      let left = null,
        middle = null,
        start = 0
      for (let i = 0, k = lane * across; i < w; i++, k += step) {
        const right = faces[k] ? tags[k] : null
        if (right === middle) continue
        if (left && middle && right && left !== right && i - start <= d) {
          const sources = [left, middle, right]
          const from = previous.filter(
            (p) => p.end >= start && p.start <= i && sources.every((s, j) => s === p.sources[j]),
          )
          for (const p of from) p.children++
          current.push({ start, end: i, sources, parent: from.length === 1 ? from[0] : null, children: 0 })
        }
        left = middle
        middle = right
        start = i
      }
      for (const row of current) {
        if (row.parent?.children === 1) row.band = row.parent.band
        else {
          row.band = { axis, sources: row.sources, spans: [] }
          bands.push(row.band)
        }
        row.band.spans.push([lane, row.start, row.end])
        row.parent = null
      }
      previous = current
    }
  }
  return bands
}

function observe({ grid, automatic }, view, n, d, primitive) {
  const w = n * d
  const bands = findBands(grid, n, d)
  return bands.map((band, indexInFrame) => {
    const { axis, spans } = band
    const index = (lane, i) => (axis === 'x' ? lane * w + i : i * w + lane)
    let kept = 0,
      samples = 0
    for (const [lane, start, end] of spans) {
      for (let i = start; i < end; i++) {
        const k = index(lane, i)
        const q = Math.floor(k / (d * w)) * n + Math.floor((k % w) / d)
        if (
          automatic.cover[q] >= 0.5 &&
          primitive[automatic.face[q]] === primitive[grid.faces[k]] &&
          automatic.color[q] === grid.rgba[k]
        )
          kept++
        samples++
      }
    }
    // A one-lane observation is still useful, but too fragile for motion.
    const [lane, lo, hi] = spans[Math.floor(spans.length / 2)]
    const points =
      spans.length < 2
        ? []
        : [lo - 1, Math.floor((lo + hi - 1) / 2), hi].map((i) => view.tap(index(lane, i), d))
    const anchors = points.every((p) => p.status === 'visible')
      ? points.map(({ face, barycentric }) => ({ face, barycentric }))
      : []
    return { number: indexInFrame + 1, band: { ...band, kept, samples, previous: null, next: null }, anchors }
  })
}

// A predicted middle point must land inside a freshly discovered span.
// Verify the original three surface points, even when the occluder shares
// their tag. Never bridge missing frames or use the destination's RGB.
function projectMatch({ anchors, band }, target, view, grid, w, d) {
  if (!anchors.length) return
  const projected = []
  for (const [i, { face, barycentric }] of anchors.entries()) {
    const p = view.project(face, barycentric, d)
    if (p.status !== 'visible') return
    const [x, y] = p.position.map((v) => Math.floor(v * d))
    const k = y * w + x
    if (!grid.faces[k] || grid.tags[k] !== band.sources[i]) return
    projected.push(band.axis === 'x' ? [x, y] : [y, x])
  }
  const [a, [pos, lane], b] = projected
  if (a[0] >= pos || b[0] <= pos) return
  const match = target[band.axis].get(lane * w + pos)
  if (match && match.band.sources.every((s, i) => s === band.sources[i])) return match
}

export function traceBands(count, n, d, loop, primitive, visit) {
  const frames = []
  for (let t = 0; t < count; t++)
    visit(t, (views, view) => {
      frames.push(observe(views, view, n, d, primitive))
    })
  // Only sparse values survive a visit. Reuse a single target raster for
  // all the points arriving from either neighbor.
  for (let t = 0; t < count; t++)
    visit(t, ({ grid }, view) => {
      // In one scan direction a sample belongs to at most one middle run.
      const target = { x: new Map(), y: new Map() }
      for (const item of frames[t]) {
        if (!item.anchors.length) continue
        for (const [lane, lo, hi] of item.band.spans)
          for (let p = lo; p < hi; p++) target[item.band.axis].set(lane * n * d + p, item)
      }
      for (const step of [-1, 1]) {
        const other = neighbor(t, step, count, loop)
        if (other === null) continue
        for (const item of frames[other]) {
          item[step === 1 ? 'back' : 'forward'] = projectMatch(item, target, view, grid, n * d, d)
        }
      }
    })
  for (const items of frames) {
    for (const item of items) {
      if (item.forward?.back !== item) continue
      item.band.next = item.forward.number
      item.forward.band.previous = item.number
    }
  }
  return frames.map((items, t) => ({ frame: t + 1, density: d, bands: items.map((item) => item.band) }))
}
