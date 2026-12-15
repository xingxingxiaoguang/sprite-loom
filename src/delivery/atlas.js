import { frameRate, timingFields } from '../timing.js'
import { outputStats } from '../pipeline/review.js'
import { innerStyle } from '../settings.js'
// Keep automatic framing implicit. Supplying a view explicitly changes
// the review identity, even when the two cameras happen to coincide.
export function sequenceSpec(clip, config, asset, entry) {
  const { model, action, size, frames, outline, protect, edgeStrength, clipIndex, framing } = config
  const meta = {
    model,
    action,
    size,
    frames,
    outline,
    ...innerStyle(config),
    protect,
    edgeStrength,
    fps: frameRate(frames, clip.timeline.durationUs / 1e6),
    ...timingFields(clip.timeline),

    method: 'stable',
    ...outputStats(clip),
    ...(clip.review ? { review: 'review.json' } : {}),
  }
  if (!clip.clip || action !== 'motion') delete meta.sourceSeconds
  if (model === 'glb') {
    meta.asset = entry?.id ?? asset
    if (entry) meta.assetHash = entry.assetHash
    if (action === 'motion' && clip.clip) {
      meta.clip = clip.clip
      meta.clipIndex = clipIndex ?? 0
      meta.duration = clip.duration
      if (framing) meta.framing = framing
    }
  }
  return meta
}
