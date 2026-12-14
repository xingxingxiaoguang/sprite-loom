import { frameRate } from '../timing.js'
import { outputStats } from '../pipeline/review.js'
import { format, defaults, innerStyle } from '../settings.js'
// Same convention for a workbench download and a full-library batch.
export function atlasSpec(entry) {
  return {
    ...entry,
    method: 'stable',
    ...defaults,
    frameWidth: format.size,
    frameHeight: format.size,
    framesPerClip: format.frames,
    layout: 'row = clip index, column = frame index, zero based',
    sourceLicense: 'CC0-1.0',
    clips: entry.clips.map((c, row) => ({ ...c, row, fps: frameRate(format.frames, c.duration) })),
  }
}

// Keep automatic framing implicit. Supplying a view explicitly changes
// the review identity, even when the two cameras happen to coincide.
export function sequenceSpec(clip, config, fps, asset, entry) {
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
    fps,
    method: 'stable',
    ...outputStats(clip),
    ...(clip.review ? { review: 'review.json' } : {}),
  }
  if (model === 'glb') {
    meta.asset = entry?.id ?? asset
    if (entry) meta.assetHash = entry.assetHash
    if (action === 'motion' && clip.clip) {
      meta.clip = clip.clip
      meta.clipIndex = clipIndex ?? 0
      meta.duration = clip.duration
      if (framing) meta.framing = framing
      if (entry) meta.loop = entry.clips[meta.clipIndex].loop
    }
  }
  return meta
}
