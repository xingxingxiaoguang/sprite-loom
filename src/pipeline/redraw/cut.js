// Minimum s/t cut for a binary keep/switch decision. A negative change
// favours switching to the source side. Reverse arcs carry residual flow.
function cut(delta, edges) {
  const count = delta.length,
    source = count,
    sink = count + 1
  const n = count + 2
  const adj = Array.from({ length: n }, () => [])
  function arc(a, b, w, back = 0) {
    adj[a].push({ to: b, cap: w, rev: adj[b].length })
    adj[b].push({ to: a, cap: back, rev: adj[a].length - 1 })
  }
  for (const [i, j, w] of edges) arc(i, j, w, w)
  for (let i = 0; i < count; i++) {
    if (delta[i] < 0) arc(source, i, -delta[i])
    else if (delta[i] > 0) arc(i, sink, delta[i])
  }
  const level = new Int32Array(n),
    cursor = new Int32Array(n),
    queue = new Int32Array(n)
  function layers() {
    level.fill(-1)
    level[source] = 0
    queue[0] = source
    let end = 1
    for (let i = 0; i < end; i++) {
      const p = queue[i]
      for (const { to, cap } of adj[p]) {
        if (cap <= 1e-10 || level[to] >= 0) continue
        queue[end++] = to
        level[to] = level[p] + 1
      }
    }
    return level[sink] >= 0
  }
  // Iterative blocking flow keeps long animation chains off the JS stack.
  while (layers()) {
    cursor.fill(0)
    let depth = 0
    queue[0] = source
    while (depth >= 0) {
      const p = queue[depth]
      if (p === sink) {
        let flow = Infinity
        for (let i = 0; i < depth; i++) {
          const u = queue[i]
          flow = Math.min(flow, adj[u][cursor[u]].cap)
        }
        for (let i = 0; i < depth; i++) {
          const u = queue[i],
            edge = adj[u][cursor[u]]
          edge.cap -= flow
          adj[edge.to][edge.rev].cap += flow
        }
        depth = 0
        continue
      }
      const list = adj[p]
      while (cursor[p] < list.length) {
        const e = list[cursor[p]]
        if (e.cap > 1e-10 && level[e.to] === level[p] + 1) break
        cursor[p]++
      }
      if (cursor[p] === list.length) {
        level[p] = -1
        depth--
      } else queue[++depth] = list[cursor[p]].to
    }
  }
  return level
}

export function energy(costs, edges, labels) {
  let total = 0
  for (let i = 0; i < labels.length; i++) total += costs[i][labels[i]]
  for (const [i, j, w] of edges) if (labels[i] !== labels[j]) total += w
  return total
}

// One alpha expansion is a global cut over a whole sequence. For different
// old labels, the pairwise table (keep/keep, switch/keep, keep/switch,
// switch/switch) is (w,w,w,0): a constant w, two -w/2 terms and a w/2 edge.
export function expand(costs, edges, labels, alpha, degree) {
  const active = new Int32Array(labels.length).fill(-1),
    delta = []
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === alpha) continue
    const d = costs[i][alpha] - costs[i][labels[i]]
    if (d >= degree[i]) continue
    active[i] = delta.length
    delta.push(d)
  }
  if (!delta.length) return 0
  const pairs = []
  for (const [i, j, w] of edges) {
    const a = active[i],
      b = active[j]
    if (a < 0 && b < 0) continue
    const old = labels[i] === labels[j] ? 0 : w
    if (a < 0) delta[b] += (labels[i] === alpha ? 0 : w) - old
    else if (b < 0) delta[a] += (labels[j] === alpha ? 0 : w) - old
    else {
      delta[a] -= old / 2
      delta[b] -= old / 2
      pairs.push([a, b, w - old / 2])
    }
  }
  const side = cut(delta, pairs)
  let gain = 0
  for (let i = 0; i < delta.length; i++) if (side[i] >= 0) gain -= delta[i]
  for (const [i, j, w] of pairs) if (side[i] >= 0 !== side[j] >= 0) gain -= w
  if (gain < 1e-9) return 0
  for (let i = 0; i < labels.length; i++) if (active[i] >= 0 && side[active[i]] >= 0) labels[i] = alpha
  return gain
}

export function solve(costs, edges, initial) {
  const labels = initial.slice()
  if (!costs.length) return labels
  const degree = new Float64Array(costs.length)
  for (const [i, j, w] of edges) {
    degree[i] += w
    degree[j] += w
  }
  for (let pass = 0; pass < 4; pass++) {
    let gain = 0
    for (let a = 0; a < costs[0].length; a++) gain += expand(costs, edges, labels, a, degree)
    if (gain < 1e-8) break
  }
  return labels
}
