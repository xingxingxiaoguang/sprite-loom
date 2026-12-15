import { sequenceSpec } from './atlas.js'
import { comparisonColumns, comparisonPng, sheetPng, sequenceZip } from './images.js'
import { sheetLayout } from '../settings.js'
import { reviewPages } from './review.js'
import { selected } from '../pipeline/review.js'
import { frameRate } from '../timing.js'

// No filesystem or browser state. The report uses one-based display numbers.
export function packageClip(clip, config, asset, entry) {
  const { T, n, review, stable, raw } = clip
  const fps = clip.duration > 0 ? frameRate(T, clip.duration) : 12
  const settings = sequenceSpec(clip, config, fps, asset, entry)
  const frames = Array.from({ length: T }, (_, i) => i + 1)
  const files = {
    'sheet.png': sheetPng(clip),
    'sequence.zip': sequenceZip(clip, settings),
    'compare.png': comparisonPng(
      raw,
      stable,
      frames,
      n,
      clip.recovery.detected.map((t) => t + 1),
    ),
  }
  const events =
    review?.events.map((e, i) => ({
      event: i + 1,
      frames: e.frames,
      status: e.status,
      choice: e.choice,
      effective: selected(e) ? 'candidate' : 'base',
      pages: [],
    })) ?? []
  for (const { index, event, frames, name, base, candidate } of reviewPages(clip)) {
    files[name] = comparisonPng(base, candidate, frames, n, event.frames)
    events[index].pages.push({ file: name, frames })
  }
  const report = {
    settings,
    layout: sheetLayout(T),
    comparison: { file: 'compare.png', columns: comparisonColumns(T), rows: ['raw', 'stable'] },
    metrics: {
      silhouette: { raw: raw.mean, stable: stable.mean },
      clipped: stable.clipped,
      ...(stable.region
        ? {
            region: {
              label: clip.diagnostic.label,
              raw: raw.region.mean,
              stable: stable.region.mean,
              normal: stable.region.normal,
            },
          }
        : {}),
    },
    detection: clip.recovery.reason,
    detected: clip.recovery.detected.map((t) => t + 1),
    ...(review
      ? { review: { file: 'review.json', scope: review.scope, rows: ['base', 'candidate'], events } }
      : {}),
  }
  return { files, report }
}
