// Shared baseline and independent read-back checks for the stroke experiments.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const n = 128
const read = (p) => JSON.parse(readFileSync(p))
function bake(job, ...args) {
  const r = JSON.parse(
    execFileSync(process.execPath, ['scripts/cli/spriteloom.js', 'project', '-', ...args], {
      input: JSON.stringify(job),
      maxBuffer: 16777216,
    }),
  )
  assert.deepEqual(r.errors, [])
  return r
}

export function project(name, ids, path, clips) {
  const job = read('jobs/native-size.json')
  job.source = 'library:' + name
  job.actions.length = 2
  const view = bake(job)
  job.pixelsPerUnit = (90 * view.pixelsPerUnit) / view.views[0].projected[0].first[1]
  job.framing = bake(job).framing
  delete job.pixelsPerUnit
  job.actions = ids.map((id) => ({ id, clip: clips[id], loop: false }))
  const r = bake(job, path)
  console.log(name, r.framing.sourceHash, r.errors, r.warnings, r.queue)
  assert.deepEqual([r.warnings, r.queue], [[], []])
  return read(path + '/author/project.json')
}

export function taps(grid, q) {
  const start = 16 * n * Math.floor(q / n) + 4 * (q % n)
  return Array.from({ length: 16 }, (_, j) => {
    const k = start + 4 * n * (j >> 2) + (j % 4)
    return grid.faces[k] ? grid.tags[k] : null
  })
}

export function verify(mark, rgba, { grid, automatic: s }, primitive, pair) {
  for (const [q, rgb] of mark.edits) {
    assert.equal(rgba[4 * q + 3], 255)
    assert.equal(rgb >>> 24, 255)
    const tags = taps(grid, q)
    const start = 16 * n * Math.floor(q / n) + 4 * (q % n)
    for (let j = 0; j < 16; j++) {
      const k = start + 4 * n * (j >> 2) + (j % 4)
      if (grid.faces[k] && primitive[grid.faces[k]] === primitive[s.face[q]] && grid.rgba[k] === s.color[q])
        assert.ok(pair.includes(tags[j]))
    }
  }
}

// Post-hoc diagnostic. A single winning cell can represent several sources.
// Never use these checks to generate the placement candidates.
export function eyeWinners({ grid, automatic: s }, primitive, left, right) {
  const winners = [new Set(), new Set()]
  for (let k = 0; k < grid.faces.length; k++) {
    if (!grid.faces[k]) continue
    const tag = grid.tags[k]
    if (tag !== left && tag !== right) continue
    const q = Math.floor(k / (16 * n)) * n + Math.floor((k % (4 * n)) / 4)
    if (s.cover[q] >= 0.5 && primitive[s.face[q]] === primitive[grid.faces[k]] && s.color[q] === grid.rgba[k])
      winners[Number(tag === right)].add(q)
  }
  return winners.map((set) => [...set])
}

export function compareEyes(obs, primitive, left, right, other, row) {
  return {
    dy: row.anchors[1].y - other.anchors[1].y,
    winners: eyeWinners(obs, primitive, left, right),
    legalRows: row.options?.map((p) => Math.floor(p.cells[1] / n)) ?? [],
  }
}
