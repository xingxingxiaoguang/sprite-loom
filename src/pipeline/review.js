import { renderFrames } from './render/output.js'
import { innerStyle } from '../settings.js'

// Frame numbers in review files are one-based. Bind decisions to the input,
// settings, actual alternatives and frame ranges, never to a display name.
async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
}

export async function makeReview(options, { scope, events }, base, candidate) {
  const schema = 'spriteloom.review'
  const { model, action, size, frames, file, outline, edgeStrength, protect } = options
  const source = { model, action, size, frames, outline, edgeStrength, protect, ...innerStyle(options) }
  source.loop = options.loop ?? (model === 'glb' ? null : true)
  if (options.timeline) source.sourceSeconds = options.timeline.sourceSeconds
  if (options.details?.pins) source.details = options.details
  if (file) {
    source.asset = await digest(file)
    source.clipIndex = options.clipIndex ?? 0
    if (options.framing) source.framing = options.framing
  }
  const pixels = new Uint32Array(2 * frames * size * size)
  for (const [i, stream] of [base, candidate].entries()) {
    stream.frames.forEach((frame, t) => pixels.set(frame.pixels, (i * frames + t) * size * size))
  }
  const identity = [schema, source, scope, events, await digest(pixels)]
  const signature = await digest(new TextEncoder().encode(JSON.stringify(identity)))
  return { schema, source, scope, signature, events }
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
      !['auto', 'base', 'candidate'].includes(choice) ||
      (choice === 'candidate' && event.status === 'unavailable') ||
      JSON.stringify(recipe.events[i].frames) !== JSON.stringify(event.frames) ||
      JSON.stringify(recipe.events[i].runs) !== JSON.stringify(event.runs)
    )
      throw new Error('复核片段或选择无效，请重新导出复核包')
    // Only a choice is editable. All measurements come from this bake.
    return { ...event, choice }
  })
}

export function selectedSamples({ base, candidate, events, scope }) {
  if (scope === 'clip') return selected(events[0]) ? candidate : base
  const accepted = events.filter(selected)
  if (!accepted.length) return base
  if (accepted.length === events.length) return candidate
  const samples = base.slice()
  for (const event of accepted) for (const frame of event.frames) samples[frame - 1] = candidate[frame - 1]
  return samples
}

// Resolve choices before edge filtering. A change can affect the outgoing
// comparison, the wraparound or even a distant mask in the same track.
function renderDecision(clip, events) {
  const { base, candidate, context } = clip.alternatives
  const samples = selectedSamples({ base, candidate, events, scope: clip.review.scope })
  return renderFrames(samples, context)
}

export function applyReview(clip, recipe) {
  if (!clip.review) throw new Error('当前动画没有可复核的形变片段')
  const events = choicesFor(clip.review, recipe)
  clip.stable = renderDecision(clip, events)
  clip.review = { ...clip.review, events }
}

// Preview a single override without modifying the actual output.
export function previewChoice(clip, index, choice) {
  const events = clip.review.events.map((e, i) => (i === index ? { ...e, choice } : e))
  return renderDecision(clip, events)
}

export function outputStats(clip) {
  const { recovery, review } = clip
  const refit = recovery.groups !== undefined && (review?.scope !== 'clip' || selected(review.events[0]))
  const { groups, coverage } = refit ? recovery : clip
  return {
    groups,
    coverage,
    refit,
    correctedFramesOneBased:
      review?.events.filter(selected).flatMap((e) => e.correctedFrames ?? e.frames) ?? [],
  }
}
