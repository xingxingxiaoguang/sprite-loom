// A source-side node means "cast shadow". A cut pays the unary mismatch
// (up to a constant) and the boundary costs of differently labelled pairs.
export function shadowCut(fractions, pairs) {
  // Zero evidence is a hard veto, even in a moving patch.
  return binaryCut(
    fractions.map((p) => (p === 0 ? -Infinity : 2 * p - 1)),
    pairs,
  )
}

// Positive margins prefer label 1. Fixed neighbors can be folded into the
// unary costs before solving. Never add an edge between different label sets.
export function binaryCut(margins, pairs) {
  const source = margins.length,
    sink = source + 1
  const graph = Array.from({ length: sink + 1 }, () => [])
  function edge(a, b, capacity, back = 0) {
    const f = { to: b, capacity },
      r = { to: a, capacity: back }
    f.reverse = r
    r.reverse = f
    graph[a].push(f)
    graph[b].push(r)
  }
  for (const [i, m] of margins.entries()) {
    if (m > 0) edge(source, i, m)
    if (m < 0) edge(i, sink, -m)
  }
  for (const [a, b, cost] of pairs) edge(a, b, cost, cost)

  // Dinic's blocking flows. On ties keep the smallest source side.
  const level = new Int32Array(graph.length),
    next = new Uint32Array(graph.length)
  function levels() {
    level.fill(-1)
    level[source] = 0
    const queue = [source]
    for (const u of queue) {
      for (const { to, capacity } of graph[u]) {
        if (level[to] !== -1 || capacity <= 1e-10) continue
        level[to] = level[u] + 1
        queue.push(to)
      }
    }
    return level[sink] !== -1
  }
  function send(u, limit) {
    if (u === sink) return limit
    for (; next[u] < graph[u].length; next[u]++) {
      const e = graph[u][next[u]]
      if (e.capacity <= 1e-10 || level[e.to] !== level[u] + 1) continue
      const flow = send(e.to, Math.min(limit, e.capacity))
      if (flow) {
        e.capacity -= flow
        e.reverse.capacity += flow
        return flow
      }
    }
    return 0
  }
  while (levels()) {
    next.fill(0)
    while (send(source, Infinity)) {
      /* exhaust this level graph */
    }
  }
  return Uint8Array.from(margins, (_, i) => level[i] >= 0)
}
