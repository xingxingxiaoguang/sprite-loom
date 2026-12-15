// A pixel covers many depth-tested points. Their drawing primitive decides
// visibility, independently of motion labels and of the colors in its ramp.
export function primitiveMap(cache) {
  const primitive = new Uint32Array(cache.triangles + 1)
  const textured = [false]
  const palettes = new Map()
  for (const { batches, faceStart } of cache.layouts) {
    for (const { start, count, sample, display } of batches) {
      const first = 1 + faceStart + start / 3
      primitive.fill(textured.length, first, first + count / 3)
      if (display) palettes.set(textured.length, display)
      textured.push(!!sample)
    }
  }
  return { primitive, textured, palettes }
}

// Vote for an observed color, with linearly decreasing support from nearby
// shades. The triangular kernel is evaluated in integer RGB units. On ties
// prefer more exact support, then the sample nearest the center of the pixel.
export function colorDistance(a, b) {
  return Math.max(
    Math.abs((a & 255) - (b & 255)),
    Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)),
    Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)),
  )
}

const radius = 48

export function colorVote(capacity) {
  const colors = new Uint32Array(capacity)
  const counts = new Uint32Array(capacity)
  const scores = new Uint32Array(capacity)
  return function choose(rgba, indices, hits, refine = false, inspect) {
    let unique = 0
    for (let i = 0; i < hits; i++) {
      const value = rgba[indices[i]]
      let j = 0
      while (j < unique && colors[j] !== value) j++
      if (j === unique) {
        colors[j] = value
        counts[j] = 0
        unique++
      }
      counts[j]++
    }
    // A strict majority also wins under the distance kernel. Zero requests
    // more texture samples. All hit colors have opaque alpha.
    // Only the diagnostic replay scores the runners-up of a majority.
    if (!inspect) {
      for (let j = 0; j < unique; j++) if (2 * counts[j] > hits) return colors[j]
    }
    if (refine) return 0
    for (let j = 0; j < unique; j++) scores[j] = radius * counts[j]
    let best = 0
    for (let j = 0; j < unique; j++) {
      for (let k = j + 1; k < unique; k++) {
        const weight = radius - colorDistance(colors[j], colors[k])
        if (weight > 0) {
          scores[j] += weight * counts[k]
          scores[k] += weight * counts[j]
        }
      }
      if (scores[j] > scores[best] || (scores[j] === scores[best] && counts[j] > counts[best])) best = j
    }
    if (inspect) inspect({ unique, colors, counts, scores, best, radius })
    return colors[best]
  }
}

export function centerFirst(n, S) {
  const width = n * S
  const area = S * S
  const radius = (k) => (2 * (k % S) + 1 - S) ** 2 + (2 * Math.floor(k / S) + 1 - S) ** 2
  return Array.from({ length: area }, (_, i) => i)
    .sort((a, b) => radius(a) - radius(b))
    .map((i) => Math.floor(i / S) * width + (i % S))
}

// The representative face owns geometry. Only an exact contributor on the
// final grid can supply the display color or the starting point of a trace.
export function colorAnchor(grid, start, order, primitive, id, winner) {
  for (const offset of order) {
    const k = start + offset
    if (primitive[grid.faces[k]] === id && grid.rgba[k] === winner) return k
  }
  throw Error('结果颜色没有对应到当前帧可见样本')
}

export function resolvePixels(n, S, { primitive, textured }, motion, reference) {
  const width = n * S
  const area = S * S
  const order = centerFirst(n, S)
  const densities = [2 * S, 4 * S]
  const orders = densities.map((density) => centerFirst(n, density))
  const visible = new Uint32Array(16 * area)
  const mask = new Uint8Array(n * n)
  const counts = new Uint32Array(textured.length)
  const choose = colorVote(visible.length)

  return function resolve(grid, resample, recolor) {
    const { faces, rgba } = grid
    let requested = 0
    mask.fill(0)
    const pixels = n * n
    const cover = new Float32Array(pixels)
    const owner = new Uint16Array(pixels)
    const regions = reference ? new Uint16Array(pixels) : null
    const face = new Uint32Array(pixels)
    const color = new Uint32Array(pixels)
    const display = recolor && new Uint32Array(pixels)
    function present(q, buffer, start, offsets, density) {
      const id = primitive[face[q]]
      const k = colorAnchor(buffer, start, offsets, primitive, id, color[q])
      display[q] = recolor(buffer, k, density, start, offsets)
    }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const start = (y * width + x) * S
        const q = y * n + x
        let hits = 0
        for (let i = 0; i < area; i++) {
          const k = start + order[i]
          if (!faces[k]) continue
          visible[hits++] = k
          counts[primitive[faces[k]]]++
        }
        if (!hits) continue
        cover[q] = hits / area
        // Center-first order also breaks ties between equally visible primitives.
        let best = 0
        let anchor = 0
        for (let i = 0; i < hits; i++) {
          const f = faces[visible[i]]
          const id = primitive[f]
          if (counts[id] > best) {
            best = counts[id]
            anchor = f
          }
          counts[id] = 0
        }
        face[q] = anchor
        owner[q] = motion ? motion[anchor - 1] + 1 : 1
        if (reference) regions[q] = reference[anchor - 1] + 1
        const id = primitive[anchor]
        let used = 0,
          minified = false,
          bands = 0
        for (let i = 0; i < hits; i++) {
          const k = visible[i]
          if (primitive[faces[k]] !== id) continue
          visible[used++] = k
          if (grid.minified) {
            if (grid.minified[faces[k]]) minified = true
            bands |= 1 << grid.bands[k]
          }
        }
        color[q] = choose(rgba, visible, used, textured[id])
        // Even unanimous centers may cover only the bright quarter of a texture.
        // Keep each depth-tested color as an equal-area sample until the vote.
        // At a lighting boundary a real highlight can occupy only a small
        // fraction of the pixel. Preserve its original 4x4 / 8x8 decision.
        const areaVote = textured[id] && minified && (bands & (bands - 1)) === 0
        if (!color[q] || areaVote) {
          const level = areaVote ? 1 : 0
          mask[q] = densities[level]
          requested |= 1 << level
          if (!color[q]) color[q] = choose(rgba, visible, used)
        } else if (display) present(q, grid, start, order, S)
      }
    for (let level = 0; level < densities.length; level++) {
      if (!(requested & (1 << level))) continue
      const density = densities[level]
      const fine = orders[level]
      // Re-test depth against every occluder, then restrict shading to the
      // already selected primitive. Never change coverage or invent a fill.
      const high = resample(mask, density)
      for (let q = 0; q < pixels; q++) {
        if (mask[q] !== density) continue
        const id = primitive[face[q]]
        const start = (Math.floor(q / n) * n * density + (q % n)) * density
        let hits = 0
        for (let i = 0; i < fine.length; i++) {
          const k = start + fine[i]
          if (primitive[high.faces[k]] === id) visible[hits++] = k
        }
        if (hits) color[q] = choose(high.rgba, visible, hits)
        if (display) {
          if (hits) present(q, high, start, fine, density)
          else {
            const base = (Math.floor(q / n) * width + (q % n)) * S
            present(q, grid, base, order, S)
          }
        }
      }
    }
    const result = { cover, owner, color, regions, face }
    if (display) result.display = display
    return result
  }
}
