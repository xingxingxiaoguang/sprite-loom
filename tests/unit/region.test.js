import assert from 'node:assert/strict'
import { test } from 'node:test'
import { annotateRegion } from '../../src/pipeline/render/region.js'

test('an off-screen diagnostic window does not wrap into another scanline or invent a normal score', () => {
  const frames = [{ pixels: Uint32Array.of(0, 1, 0, 0) }, { pixels: Uint32Array.of(0, 0, 0, 0) }]
  const stream = { frames }
  annotateRegion(
    stream,
    {
      bounds: [0, 1, 1, 2],
      offsets: [
        { x: -1, y: 0 },
        { x: 0, y: 0 },
      ],
      hits: [0],
    },
    2,
  )
  assert.deepEqual(stream.region, { mean: 0, changes: [0, 0], normal: null, pairs: 0 })
})
