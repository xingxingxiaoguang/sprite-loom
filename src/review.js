// Frame numbers in review files are one-based. Bind decisions to the
// actual alternatives and clip, never to a display name or timing alone.
const legacy = 'pixelbake.review/1'
const loop = 'pixelbake.review/2'
async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
}

export async function makeReview(options, events, base, candidate, wholeLoop = false) {
  const schema = wholeLoop ? loop : legacy
  const { model, action, size, frames, outline, file } = options
  const source = { model, action, size, frames, outline: !!outline }
  if (model === 'glb') {
    source.asset = await digest(file)
    if (options.clipIndex) source.clipIndex = options.clipIndex
    if (options.framing) source.framing = options.framing
  }
  const pixels = new Uint32Array(2 * frames * size * size)
  for (const [i, stream] of [base, candidate].entries()) {
    stream.frames.forEach((frame, t) => pixels.set(frame.pixels, (i * frames + t) * size * size))
  }
  const identity = [
    schema,
    source,
    events.map(({ frames, status, runs }) => (wholeLoop ? [frames, status, runs] : [frames, status])),
    await digest(pixels),
  ]
  const signature = await digest(new TextEncoder().encode(JSON.stringify(identity)))
  return { schema, source, signature, events, ...(wholeLoop ? { scope: 'loop' } : {}) }
}

export function selected(event) {
  return event.choice === 'candidate' || (event.choice === 'auto' && event.status === 'auto')
}

export function choicesFor(review, recipe) {
  if (
    recipe?.schema !== review.schema ||
    recipe.scope !== review.scope ||
    recipe.signature !== review.signature ||
    !Array.isArray(recipe.events) ||
    recipe.events.length !== review.events.length
  )
    throw new Error('复核文件与当前动画或烘焙设置不匹配')
  return review.events.map((event, i) => {
    const choice = recipe.events[i]?.choice
    if (
      !['auto', review.schema === loop ? 'b24' : 'b2', 'candidate'].includes(choice) ||
      (choice === 'candidate' && event.status === 'unavailable') ||
      JSON.stringify(recipe.events[i].frames) !== JSON.stringify(event.frames) ||
      (review.schema === loop && JSON.stringify(recipe.events[i].runs) !== JSON.stringify(event.runs))
    )
      throw new Error('复核片段或选择无效，请重新导出复核包')
    // Ignore external scores, thresholds and recommendations.
    return { ...event, choice }
  })
}

// Contiguous pulses form one decision. For a selected run take both its
// frames and the outgoing comparison on the next (unchanged) frame.
// This keeps cyclic differences, masks and displayed averages in sync.
export function applyReview(clip, recipe) {
  const { review, b2, candidate, T } = clip
  const events = choicesFor(review, recipe)
  if (review.schema === loop) {
    clip.review = { ...review, events }
    clip.b25 = selected(events[0]) ? candidate : clip.b24
    return
  }
  const take = new Set()
  for (const event of events) if (selected(event)) for (const frame of event.frames) take.add(frame - 1)
  let output = b2
  if (take.size) {
    const use = (t) => take.has(t) || take.has((t + T - 1) % T)
    const frames = b2.frames.map((frame, t) => (use(t) ? candidate.frames[t] : frame))
    output = {
      frames,
      mean: frames.reduce((s, f) => s + f.changed, 0) / T,
      clipped: frames.some((f) => f.clipped),
    }
    if (b2.visor) {
      const changes = b2.visor.changes.map((v, t) => (use(t) ? candidate.visor.changes[t] : v))
      const hits = new Set(clip.diagnostic.hits)
      const clean = changes.filter((_, t) => !hits.has(t) && !hits.has((t + T - 1) % T))
      const mean = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length
      output.visor = { changes, mean: mean(changes), normal: mean(clean), pairs: clean.length }
    }
  }
  clip.review = { ...review, events }
  clip.b24 = output
  clip.b25 = output
}
