import { sequenceSpec } from './atlas.js'
import { comparisonColumns, comparisonPng, sheetPng, sequenceZip } from './images.js'
import { sheetLayout } from '../settings.js'
import { reviewEvidence } from './review.js'

// No filesystem or browser state. The report uses one-based display numbers.
export function packageClip(clip, config, asset, entry) {
  const { T, n, review, stable, raw } = clip
  const settings = sequenceSpec(clip, config, asset, entry)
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
  const { events, pages } = reviewEvidence(clip)
  Object.assign(files, pages)
  const report = {
    settings,
    layout: sheetLayout(T),
    comparison: { file: 'compare.png', columns: comparisonColumns(T), rows: ['raw', 'stable'] },
    metrics: {
      silhouette: { raw: raw.mean, stable: stable.mean, pairs: stable.pairs },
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
    runs: clip.recovery.runs,
    detected: clip.recovery.detected.map((t) => t + 1),
    ...(review
      ? { review: { file: 'review.json', scope: review.scope, rows: ['base', 'candidate'], events } }
      : {}),
  }
  return { files, report }
}
