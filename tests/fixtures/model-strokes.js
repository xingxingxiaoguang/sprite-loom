// Research only. Model anchors position a fixed-size symbol on the visible substrate.
// A and B are two source islands, face is the allowed support under the ink.
import assert from 'node:assert/strict'
import { cacheRaster } from '../../src/pipeline/render/raster.js'
import { primitiveMap } from '../../src/pipeline/render/resolve.js'

function placements(n, [a, b], allowed, width) {
  assert.ok(width === 1 || width === 2)
  const options = []
  if (b.y <= a.y) return options
  for (let y = Math.floor(b.y) - 2; y <= Math.floor(b.y) + 2; y++)
    for (let x = Math.floor(b.x) - 2; x <= Math.floor(b.x) + 2; x++)
      for (let left = x - width + 1; left <= x; left++) {
        if (left < 0 || left + width > n || y < 2 || y >= n) continue
        const top = (y - 2) * n + left,
          bottom = y * n + x
        const da = (left + width / 2 - a.x) ** 2 + (y - 1.5 - a.y) ** 2
        const db = (x + 0.5 - b.x) ** 2 + (y + 0.5 - b.y) ** 2
        if (Math.max(da, db) > 1.5 ** 2) continue
        const upper = width === 1 ? [top] : [top, top + 1]
        const cells = [...upper, bottom]
        if (!allowed(bottom) || !upper.every((q) => allowed(q) && allowed(q + n))) continue
        const moved = cells.filter((q, i) => !allowed(q, i === width ? 1 : 0))
        options.push({ cells, moved, cost: da + db })
      }
  return options.sort((p, q) => p.cost - q.cost)
}

export function placeStrokes(n, anchors, allowed, requireTap, width = 2) {
  return placements(n, anchors, allowed, width).find((p) => !requireTap || !p.moved.length)
}

// Intervals are half-open. A blocked but visible pose vetoes the entire run.
export function visibleRuns(rows, ready = (row) => row.free) {
  const runs = []
  for (let t = 0; t < rows.length; t++) {
    if (!rows[t].visible.every(Boolean)) continue
    if (runs.at(-1)?.end !== t) runs.push({ start: t, end: t, complete: true })
    const run = runs.at(-1)
    run.end++
    if (!ready(rows[t])) run.complete = false
  }
  return runs
}

// Only for small, solid, fixed-topology source islands in the experiment.
export function distanceChange(positions, ids) {
  const distance = (p, i, j) => Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2])
  let max = 0
  for (let i = 0; i < ids.length; i++)
    for (let j = 0; j < i; j++) {
      const a = ids[i] * 3,
        b = ids[j] * 3,
        reference = distance(positions[0], a, b)
      for (const p of positions) max = Math.max(max, Math.abs(distance(p, a, b) - reference))
    }
  return max
}

export function modelStrokes(
  cache,
  fit,
  camera,
  n,
  [upper, lower, face],
  rigid = false,
  { width = 2, scoped = false, onConflict } = {},
) {
  return strokePlate(
    cache,
    fit,
    camera,
    n,
    [upper, lower, face],
    { rigid, scoped, onConflict, vertical: true },
    ({ result, allowed, removed, colors, original }) => {
      const { anchors } = result
      function draw(mark) {
        if (!mark) return null
        const patch = new Map(removed)
        mark.cells.forEach((q, j) => patch.set(q, colors[j === width ? 1 : 0]))
        const edits = [...patch].filter(([q, color]) => color !== original.color[q])
        return { ...mark, edits }
      }
      const options = placements(n, anchors, allowed, width)
      result.local = draw(options.find((p) => !p.moved.length))
      result.free = draw(options[0])
      if (scoped && width === 1) result.options = options.map(draw)
      if (!result.free) result.reason = 'space'
    },
  )
}

// The first two tags are the anchors. Any remaining ink can yield space
// to them, but still participates in the geometric deformation check.
export function strokePlate(
  cache,
  fit,
  camera,
  n,
  tags,
  { rigid, scoped, onConflict, vertical, retain },
  layout,
) {
  const face = tags.at(-1),
    names = tags.slice(0, -1)
  const permitted = new Set([...names, face])
  assert.equal(permitted.size, tags.length)
  const vertices = names.map(() => new Set()),
    colors = []
  const layouts = cache.layouts.map((l) => {
    // Degenerate only those faces. Preserve the fit, primitive indices and
    // original depth competition of every other triangle.
    const index = l.index?.slice() ?? Uint32Array.from({ length: l.count }, (_, i) => i)
    for (const batch of l.batches) {
      assert.ok(!batch.sample)
      for (let i = batch.start; i < batch.start + batch.count; i += 3) {
        const side = names.indexOf(batch.source.tag(i))
        if (side < 0) continue
        colors[side] = batch.ramp[2] >>> 0
        for (let j = 0; j < 3; j++) vertices[side].add(l.start + index[i + j])
        index[i + 1] = index[i + 2] = index[i]
      }
    }
    return { ...l, index }
  })
  assert.ok(vertices.every((set) => set.size))
  const change = rigid
    ? (distanceChange(
        cache.positions,
        vertices.flatMap((set) => [...set]),
      ) *
        n *
        camera.zoom) /
      (camera.right - camera.left)
    : null
  const clean = cacheRaster({ ...cache, layouts }, fit, camera, n, 4)
  const { primitive } = primitiveMap(cache)
  // A second depth test may change presence, never drawing permissions or the clean plate.
  return (t, { grid, automatic: original, data, delta }, visibility = grid) => {
    const anchors = vertices.slice(0, 2).map((set) => {
      const mid = (axis) => {
        const coords = Array.from(set, (i) => data[4 * i + axis] + (delta?.[2 * i + axis] ?? 0))
        return (Math.min(...coords) + Math.max(...coords)) / 2
      }
      return { x: mid(0), y: mid(1) }
    })
    const visible = [0, 0]
    for (let k = 0; k < visibility.faces.length; k++)
      if (visibility.faces[k]) {
        const side = names.indexOf(visibility.tags[k])
        if (side === 0 || side === 1) visible[side]++
      }
    const result = { anchors, visible, change }
    if (!visible.every(Boolean)) return { ...result, reason: 'hidden' }
    if (rigid && !(change <= 0.001)) return { ...result, reason: 'deformed' }
    if (vertical && (rigid ? anchors[1].y <= anchors[0].y : anchors[1].y - anchors[0].y < 1))
      return { ...result, reason: 'spacing' }
    clean.project(t)
    clean.raster(true, ({ grid: under, automatic: base }) => {
      const info = new Map()
      function cell(q) {
        if (!info.has(q)) {
          const start = (Math.floor(q / n) * n * 4 + (q % n)) * 4
          let skin = 0,
            ink = false,
            foreign = false
          const taps = new Set(),
            winners = new Set(),
            present = new Set()
          for (let j = 0; j < 16; j++) {
            const k = start + Math.floor(j / 4) * 4 * n + (j % 4)
            if (under.faces[k] && under.tags[k] === face) skin++
            if (visibility.faces[k]) present.add(visibility.tags[k])
            if (!grid.faces[k]) continue
            taps.add(grid.tags[k])
            if (
              primitive[grid.faces[k]] === primitive[original.face[q]] &&
              grid.rgba[k] === original.color[q]
            ) {
              winners.add(grid.tags[k])
              if (names.includes(grid.tags[k])) ink = true
              if (!permitted.has(grid.tags[k])) foreign = true
            }
          }
          info.set(q, { skin, taps, ink, foreign, winners, present })
        }
        return info.get(q)
      }
      const allowed = (q, i) =>
        i === undefined
          ? !cell(q).foreign && cell(q).skin > 8 && original.cover[q] >= 0.5
          : cell(q).taps.has(names[i])
      const removed = []
      for (let q = 0; q < n * n; q++) {
        const covered = base.cover[q] >= 0.5
        const opaque = original.cover[q] >= 0.5
        if (covered === opaque && (!opaque || base.color[q] === original.color[q])) continue
        const { ink, foreign } = cell(q)
        const conflict = covered !== opaque ? 'silhouette' : foreign ? 'foreign' : null
        if (conflict) onConflict?.(q, conflict, grid, under)
        // A clean plate is a source of replacement colors. In scoped mode
        // only an original ink winner needs erasing. All other pixels stay put.
        if (scoped && (!ink || !opaque)) continue
        if (conflict) {
          // An existing contour can be kept in place. It is never a new
          // drawing surface. Inspect all conflicts, including rejected ones.
          if (retain && opaque && !covered && ink && retain(q, cell(q), result, original, base)) continue
          result.reason ??= conflict
          if (!retain) return
          continue
        }
        removed.push([q, base.color[q]])
      }
      if (!result.reason) layout({ result, allowed, removed, colors, original })
    })
    return result
  }
}
