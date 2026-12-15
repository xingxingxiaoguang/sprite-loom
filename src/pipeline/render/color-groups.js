// Bind once to the source batches. A pixel can have several exact winners
// in the same batch, so classify before combining equal RGB values.
export function bindColorGroups(cache, regions) {
  if (!Array.isArray(regions) || !regions.length) throw Error('色组需要非空 regions 数组')
  const batches = cache.layouts.flatMap((layout) => layout.batches)
  const lists = new Map()
  const index = (v) => Number.isSafeInteger(v) && v >= 0
  for (const region of regions) {
    if (!region || Object.keys(region).some((k) => !['id', 'material', 'mesh', 'rect'].includes(k)))
      throw Error('色组区域只接受 id、material、mesh、rect')
    const { id, material, mesh, rect } = region
    if (typeof id !== 'string' || !/^[-_\p{L}\p{N}]{1,80}$/u.test(id))
      throw Error('色组 id 需要 1–80 个字母、汉字、数字、横线或下划线')
    if (!index(material) || (mesh !== undefined && !index(mesh))) throw Error('材质与网格序号从 0 开始')
    if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(index) || !rect[2] || !rect[3])
      throw Error('rect 需要整数左、上和正整数宽、高')
    const [x, y, w, h] = rect
    let found = false
    for (const batch of batches) {
      if (batch.source?.material !== material || (mesh !== undefined && batch.source.mesh !== mesh)) continue
      found = true
      if (!batch.sample?.source) throw Error('色组需要可读取的贴图和 UV')
      const [width, height] = batch.sample.size
      if (x + w > width || y + h > height) throw Error('色组 ' + id + ' 超出贴图范围')
      if (!lists.has(batch)) lists.set(batch, [])
      const rules = lists.get(batch)
      for (const r of rules) {
        if (x < r.right && y < r.bottom && x + w > r.x && y + h > r.y && r.id !== id)
          throw Error('色组区域重叠 ' + r.id + ' / ' + id)
      }
      rules.push({ x, y, right: x + w, bottom: y + h, id })
    }
    if (!found) throw Error('色组 ' + id + ' 未找到对应的材质与网格')
  }
  return (batch, point) => {
    const rules = lists.get(batch)
    if (!rules || !point) return null
    const { x, y } = point
    for (const r of rules) if (x >= r.x && x < r.right && y >= r.y && y < r.bottom) return r.id
    return null
  }
}

export function groupVotes(sources) {
  const counts = new Map()
  let unassigned = 0
  for (const { group, exact } of sources) {
    if (group === null) unassigned += exact
    else counts.set(group, (counts.get(group) ?? 0) + exact)
  }
  const groups = Array.from(counts, ([id, exact]) => ({ id, exact }))
  let status = 'empty'
  if (groups.length > 1) status = 'mixed'
  else if (groups.length) status = unassigned ? 'partial' : 'single'
  else if (unassigned) status = 'unassigned'
  return { status, groups, unassigned }
}

// Keep the whole-clip report bounded by frame and group count. A reported
// position can be submitted as a manual point for full ballot evidence.
export function summarizeGroups(frame, n, { cover, color }, sourcesAt, onCell) {
  const summary = {
    frame,
    visible: 0,
    single: 0,
    shared: 0,
    mixed: 0,
    partial: 0,
    unassigned: 0,
    examples: {},
  }
  const groups = new Map()
  for (let q = 0; q < cover.length; q++) {
    if (cover[q] < 0.5) continue
    const x = q % n,
      y = Math.floor(q / n)
    const sources = sourcesAt(x, y)
    const grouping = groupVotes(sources)
    const { status } = grouping
    if (status === 'empty') throw Error('可见格缺少胜出色来源')
    summary.visible++
    summary[status]++
    onCell?.({ frame, x, y, color: color[q], sources, grouping })
    if (status !== 'single') {
      summary.examples[status] ??= [x, y]
      continue
    }
    const { group: id, texel } = sources[0]
    if (!groups.has(id)) groups.set(id, { id, pixels: 0, shared: 0, at: [x, y] })
    const group = groups.get(id)
    group.pixels++
    if (sources.some((s) => s.texel !== texel)) {
      group.shared++
      summary.shared++
      summary.examples.shared ??= [x, y]
    }
  }
  return { ...summary, groups: [...groups.values()] }
}
