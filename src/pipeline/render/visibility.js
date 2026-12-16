import { cacheRaster } from './raster.js'

// A projected source can serve as its own registration reference only if
// every vertex has the same offset. Never infer that from the face majority.
function referenceVertices(cache, tag) {
  const vertices = new Set()
  for (const { batches, index, start } of cache.layouts) {
    for (const b of batches) {
      if (b.sample || !b.source?.tag) throw Error('visibility 需要带来源标识的无贴图网格')
      for (let i = b.start; i < b.start + b.count; i += 3) {
        if (b.source.tag(i) !== tag) continue
        for (let j = i; j < i + 3; j++) vertices.add(start + (index ? index[j] : j))
      }
    }
  }
  if (!vertices.size) throw Error('找不到几何来源 ' + tag)
  return [...vertices]
}

function offset(fit, track, vertices) {
  const delta = (i, axis) => fit.weights[i] * track[fit.ids[i]][axis]
  const dx = delta(vertices[0], 'dx'),
    dy = delta(vertices[0], 'dy')
  if (vertices.some((i) => delta(i, 'dx') !== dx || delta(i, 'dy') !== dy)) return null
  return { dx, dy }
}

function hits({ faces, tags }, tag) {
  let count = 0
  for (let i = 0; i < faces.length; i++) if (faces[i] && tags[i] === tag) count++
  return count
}

// Compare the same ray through the same target. Counters are directional:
// a partial reveal and an equally large new occlusion can cancel in totals.
function compare(aligned, together, tag) {
  const lost = new Map(),
    gained = new Map()
  const add = (table, key) => table.set(key, (table.get(key) ?? 0) + 1)
  for (let i = 0; i < aligned.faces.length; i++) {
    const a = aligned.faces[i] ? aligned.tags[i] : null
    const b = together.faces[i] ? together.tags[i] : null
    if (a === b) continue
    if (b === tag) add(lost, a)
    if (a === tag) add(gained, b)
  }
  const groups = (table) => Array.from(table, ([tag, samples]) => ({ tag, samples }))
  return { lostTo: groups(lost), gainedFrom: groups(gained) }
}

export function traceVisibility(cache, camera, fit, n, density, tag) {
  const vertices = referenceVertices(cache, tag)
  const shifts = fit.tracks.map((track) => offset(fit, track, vertices))
  const raw = cacheRaster(cache, null, camera, n, density)
  const aligned = cacheRaster(cache, fit, camera, n, density)
  const together = cacheRaster(
    cache,
    {
      ...fit,
      ids: new Uint16Array(cache.count),
      weights: new Float32Array(cache.count).fill(1),
      tracks: shifts.map((shift) => [shift]),
    },
    camera,
    n,
    density,
  )
  return shifts.map((shift, t) => {
    const row = {
      frame: t + 1,
      density,
      shift,
      status: shift ? 'compared' : 'mixed',
      raw: null,
      aligned: null,
      together: null,
      lostTo: null,
      gainedFrom: null,
    }
    raw.project(t)
    raw.raster(true, ({ grid }) => {
      row.raw = hits(grid, tag)
    })
    aligned.project(t)
    aligned.raster(true, ({ grid }) => {
      row.aligned = hits(grid, tag)
      if (!shift) return
      together.project(t)
      together.raster(true, (other) => {
        row.together = hits(other.grid, tag)
        Object.assign(row, compare(grid, other.grid, tag))
      })
    })
    return row
  })
}
