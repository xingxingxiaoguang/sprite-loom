// Minimize worst-case displayed error over every texel and light band.
// Only an actual texel in the component is eligible to represent it.
export function splitChart({ sample, raw, stride, absolute, stats }) {
  const center = new Int32Array(raw.length),
    small = new Int32Array(raw.length)
  const mark = new Uint8Array(raw.length)
  const ramps = new Map()
  function ramp(q) {
    let v = ramps.get(raw[q])
    if (!v) {
      v = new Uint8Array(12)
      for (let i = 0; i < 4; i++) {
        const c = sample.shadeAt(absolute(q), i)
        for (let j = 0; j < 3; j++) v[3 * i + j] = c >>> (j * 8)
      }
      ramps.set(raw[q], v)
    }
    return v
  }
  function partition(ids, n, depth = 0) {
    if (n === 1) {
      const q = ids[0]
      if (!depth) center[q] = absolute(q) + 1
      small[q] = absolute(q) + 1
      stats.leaves++
      return
    }
    const low = new Uint8Array(12).fill(255),
      high = new Uint8Array(12),
      sum = new Float64Array(12)
    for (let i = 0; i < n; i++) {
      const v = ramp(ids[i])
      for (let j = 0; j < 12; j++) {
        low[j] = Math.min(low[j], v[j])
        high[j] = Math.max(high[j], v[j])
        sum[j] += v[j]
      }
    }
    let axis = 0
    for (let j = 1; j < 12; j++) if (high[j] - low[j] > high[axis] - low[axis]) axis = j
    let best = Infinity,
      error = Infinity,
      cost = Infinity
    for (let i = 0; i < n; i++) {
      const q = ids[i],
        v = ramp(q)
      let worst = 0,
        total = 0
      for (let j = 0; j < 12; j++) {
        worst = Math.max(worst, high[j] - v[j], v[j] - low[j])
        // Omit the constant sum of squared source values.
        total += v[j] * (v[j] * n - 2 * sum[j])
      }
      if (worst < error || (worst === error && (total < cost || (total === cost && q < best)))) {
        best = q
        error = worst
        cost = total
      }
    }
    const label = absolute(best) + 1
    if (!depth) {
      stats.centerError = Math.max(stats.centerError, error)
      for (let i = 0; i < n; i++) center[ids[i]] = label
    }
    if (error <= 8) {
      stats.leaves++
      stats.leafError = Math.max(stats.leafError, error)
      for (let i = 0; i < n; i++) small[ids[i]] = label
      return
    }
    // Split on the widest displayed channel. Separate disconnected
    // components before choosing their swatches. Depth-specific labels
    // keep ancestors' pending siblings out of this flood fill.
    const cut = low[axis] + high[axis]
    for (let i = 0; i < n; i++) {
      const q = ids[i]
      mark[q] = 2 * depth + 1 + Number(2 * ramp(q)[axis] > cut)
    }
    const queue = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      const seed = ids[i],
        side = mark[seed]
      if (!side) continue
      let count = 0
      function push(q) {
        if (mark[q] !== side) return
        mark[q] = 0
        queue[count++] = q
      }
      push(seed)
      for (let k = 0; k < count; k++) {
        const q = queue[k]
        if (q % stride) push(q - 1)
        if (q % stride !== stride - 1) push(q + 1)
        push(q - stride)
        push(q + stride)
      }
      partition(queue, count, depth + 1)
    }
  }
  return { center, small, partition }
}

export function rgb444(color) {
  const round = (n) => Math.round((n & 255) / 17) * 17
  return (0xff000000 | round(color) | (round(color >>> 8) << 8) | (round(color >>> 16) << 16)) >>> 0
}

// Contract the palette only when all occurrences agree on provenance.
// A proposed identity is a real constraint, including every skipped cell.
export function unanimousPalette(group) {
  const known = new Map()
  for (const { rows } of group)
    for (const { base, small } of rows)
      for (let q = 0; q < base.length; q++) {
        const a = base[q],
          b = small[q]
        if (!a) continue
        if (!known.has(a)) known.set(a, b)
        else if (known.get(a) !== b) known.set(a, a)
      }
  return ({ base, small }) => base.map((a, q) => (known.get(a) === small[q] ? small[q] : a))
}
