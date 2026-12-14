import { refitNormal } from './recovery.js'
import { proposeContinuity } from './continuity.js'

// B2.5 only intervenes where B2.4 rejected the whole animation by count.
// A strict majority of clean poses is needed for the edge-length median.
// Re-fitting changes the sampling phase on ordinary frames as well, so
// these runs share one reversible decision, not independent frame splices.
export function proposeBursts(cache, camera, n, reference, legacy) {
  const { reason, detected } = legacy.info
  if (reason !== 'sustained') return { reason: 'unchanged' }
  if (detected.length * 2 >= cache.positions.length) return { reason: 'insufficient' }
  const normal = refitNormal(cache, camera, n, reference, legacy.samples, legacy.info)
  if (!normal.fit.groups) return { reason: 'unfitted' }
  const { samples, events } = proposeContinuity(cache, camera, n, reference, normal)
  const automatic = events.length > 0 && events.every((e) => e.status === 'auto')
  const event = {
    frames: detected.map((t) => t + 1),
    runs: events.map(({ frames, status }) => ({ frames, status })),
    correctedFrames: events.filter((e) => e.status !== 'unavailable').flatMap((e) => e.frames),
    evidence: events.flatMap((e) => e.evidence),
    status: automatic ? 'auto' : 'review',
    choice: 'auto',
  }
  return { reason: 'proposed', samples, event, groups: normal.fit.groups, coverage: normal.fit.coverage }
}
