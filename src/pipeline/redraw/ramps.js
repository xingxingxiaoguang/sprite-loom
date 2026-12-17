// Each row is an art direction decision for a family of source pigments.
// Classification uses unlit albedo, so a moving shadow never changes family.
export function compileRamps(ramps) {
  const valid = (x) => typeof x === 'string' && /^#[a-f0-9]{6}$/i.test(x)
  if (!Array.isArray(ramps) || !ramps.length) throw Error('ramps 需要一组材质色阶')
  const references = new Set(),
    colors = new Set()
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const rows = ramps.map((row) => {
    if (
      !valid(row?.base) ||
      references.has(row.base.toLowerCase()) ||
      !Array.isArray(row.shades) ||
      row.shades.length !== 5 ||
      !row.shades.every(valid) ||
      Object.keys(row).some((k) => k !== 'base' && k !== 'shades')
    )
      throw Error('每个色阶需要唯一 base 和五个 shades，均为 #RRGGBB')
    references.add(row.base.toLowerCase())
    for (const c of row.shades) colors.add(c.toLowerCase())
    const [r, g, b] = rgb(row.base)
    return { r, g, b, shades: row.shades.map(rgb) }
  })
  const cache = new Map()
  function target(pigment, light, facing, blocked) {
    let ramp = cache.get(pigment)
    if (!ramp) {
      const x = pigment & 255,
        y = (pigment >>> 8) & 255,
        z = (pigment >>> 16) & 255
      let best = Infinity
      for (const { r, g, b, shades } of rows) {
        const d = 0.3 * (x - r) ** 2 + 0.48 * (y - g) ** 2 + 0.22 * (z - b) ** 2
        if (d < best) {
          best = d
          ramp = shades
        }
      }
      cache.set(pigment, ramp)
    }
    if (light < -0.12) return ramp[0]
    if (blocked) return ramp[1]
    if (light > 0.22 && Math.abs(facing) < 0.44) return ramp[4]
    return ramp[light < 0.32 ? 1 : light < 0.76 ? 2 : 3]
  }
  return { palette: [...colors], target }
}
