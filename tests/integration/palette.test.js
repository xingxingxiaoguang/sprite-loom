import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traceJob } from '../../scripts/cli/trace.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { planProject } from '../../src/inputs/project.js'
import job from '../../jobs/palette-trace.json' with { type: 'json' }
import { auditPair } from '../fixtures/mage-groups.js'

test('a shared mage view has mixed exact contributors at every production density', async () => {
  const { options } = await resolveInput(job, process.cwd())
  const plan = await planProject(
    {
      direction: { id: 'main', yaw: -0.77 + Math.PI / 2, pitch: 0.09 },
      actions: [
        { id: 'run', clip: 'Running_A', loop: true },
        { id: 'cast', clip: 'Spellcast_Long', loop: false },
      ],
    },
    options.file,
  )
  assert.deepEqual(plan.framing, job.framing)
  const { traces, framing } = await traceJob('jobs/palette-trace.json')
  assert.deepEqual(framing, job.framing)
  assert.deepEqual(
    traces.map((t) => t.source.density),
    [4, 8, 16],
  )
  const first = traces[0].source
  assert.equal(first.pixel.coverage, 1)
  assert.deepEqual(
    first.pixel.votes.sources.map(({ texel, exact, nearest }) => [texel, exact, nearest]),
    [
      ['#534f7e', 5, [1, 1]],
      ['#544f7e', 3, [2, 1]],
    ],
  )
  assert.ok(first.pixel.votes.sources.every((s) => s.faces[0] === first.face))
  for (const { source } of traces) {
    const { votes, color } = source.pixel
    assert.equal(color, '#28253f')
    assert.equal(source.pointColor, color)
    assert.ok(votes.sources.every((s) => s.band === 0))
    assert.ok(votes.sources.some((s) => s.texel === '#544f7e'))
    assert.ok(votes.sources.some((s) => s.texel !== '#544f7e'))
    const winner = votes[votes.used].ranking[0]
    assert.deepEqual(votes.sources[0].nearest, winner.nearest)
    assert.equal(
      votes.sources.reduce((sum, s) => sum + s.exact, 0),
      winner.exact,
    )
  }
})

test('one partition across six actions agrees with UV faces and independent game readback', async () => {
  const scan = await traceJob('jobs/group-trace.json')
  assert.equal(scan.selection, 'groups')
  assert.equal(scan.count, 24)
  const rows = []
  for (let pair = 0; pair < 3; pair++) {
    const result = await auditPair(pair, ({ frames, result }) => {
      if (result.name === 'Running_A') assert.deepEqual(frames, scan.traces)
    })
    rows.push(...result)
  }
  for (const r of rows) {
    assert.ok(r.robe && r.hat && r.unassigned && r.shared, r.name)
    assert.equal(r.mixed + r.partial + r.ambiguous, 0, r.name)
  }
  // In the last two unused motions, the head uses the same purple strip
  // as the hat. The original 361 mixed-color cells stay in the regression.
  assert.deepEqual(
    rows.map((r) => r.collisions),
    [0, 0, 225, 136, 353, 438],
  )
  assert.deepEqual(
    rows.map((r) => r.head),
    [0, 0, 0, 12, 103, 61],
  )
})
