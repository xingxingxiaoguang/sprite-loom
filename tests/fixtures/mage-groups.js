import { bakeCache } from '../../src/pipeline/bake-cache.js'
import { Matrix3 } from 'three'
import assert from 'node:assert/strict'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { planProject } from '../../src/inputs/project.js'
import { produce } from '../../src/produce.js'
import { traceSurface } from '../../src/pipeline/render/trace.js'
import { resolveInput } from '../../scripts/cli/sources.js'
import { readActionData } from './read-action-set.js'
import partition from '../../jobs/mage-groups.json' with { type: 'json' }

// Independent oracle for this asset only. Every triangle fits entirely
// within one 128 x 256 tile, away from its edge. Inspect the three input
// UVs and the node name without consulting the trace or its rectangles.
function reference(scene) {
  const labels = [null]
  scene.traverseVisible((obj) => {
    if (!obj.isMesh) return
    const {
      attributes: { uv },
      index,
    } = obj.geometry
    assert.ok(obj.material.map.matrix.equals(new Matrix3()))
    const tile = (k) => {
      const x = 8 * uv.getX(k),
        y = 4 * uv.getY(k)
      assert.ok(x > 0 && x < 8 && y > 0 && y < 4)
      assert.ok(Math.abs(x - Math.round(x)) > 0.001 && Math.abs(y - Math.round(y)) > 0.001)
      return 8 * Math.floor(y) + Math.floor(x)
    }
    for (let i = 0; i < index.count; i += 3) {
      const t = tile(index.getX(i))
      assert.equal(t, tile(index.getX(i + 1)))
      assert.equal(t, tile(index.getX(i + 2)))
      let label = null
      if (t === 8) {
        assert.ok(['Mage_ArmLeft', 'Mage_ArmRight', 'Mage_Body'].includes(obj.name))
        label = 'robe'
      } else if (t === 9) {
        assert.ok(['Mage_Head', 'Mage_Hat'].includes(obj.name))
        label = obj.name === 'Mage_Hat' ? 'hat' : 'head'
      }
      labels.push(label)
    }
  })
  return labels
}

export const cases = [
  ['Idle', 'Walking_A'],
  ['Running_A', 'Spellcast_Long'],
  ['Dodge_Forward', 'Fishing_Reeling'],
]

export async function auditPair(pair, onClip) {
  const { options, entry } = await resolveInput({ source: 'library:adventurers-mage' }, process.cwd())
  assert.equal(partition.sourceHash, entry.assetHash)
  const job = {
    direction: { id: 'main', yaw: -0.77 + (pair * Math.PI) / 2, pitch: 0.09 },
    actions: cases[pair].map((clip) => ({
      id: clip,
      clip,
      loop: entry.clips.find((c) => c.name === clip).loop,
    })),
  }
  if (!pair) job.framing = { ...entry.framing, size: 64, sourceHash: entry.assetHash }
  const plan = await planProject(job, options.file)
  const { manifest, png } = await produce(job, plan, options.file)
  const game = readActionData(manifest, png)
  const results = []
  for (const { name, clipIndex, plan: timeline, loop } of plan.actions) {
    const settings = {
      ...options,
      clipIndex,
      loop,
      timeline,
      frames: 24,
      framing: plan.views[0].framing,
      traceSources: true,
    }
    const world = await makeScene(settings)
    const cache = captureGeometry(world, 24)
    const labels = reference(world.scene)
    assert.equal(labels.length, cache.triangles + 1)
    const pixels = game.action(name).frames.map((f) => game.pixels(f))
    const masks = pixels.map(() => new Uint8Array(4096))
    let collisions = 0,
      ambiguous = 0,
      seen = 0
    function onCell({ frame, x, y, color, sources, grouping }) {
      const q = y * 64 + x
      assert.equal(color, pixels[frame - 1].readUInt32LE(4 * q))
      seen++
      const originalConflict =
        sources.some((s) => s.texel === '#544f7e') && sources.some((s) => s.texel !== '#544f7e')
      if (originalConflict) {
        collisions++
        if (grouping.status !== 'single') ambiguous++
      }
      for (const s of sources) for (const f of s.faces) assert.equal(s.group, labels[f])
      if (grouping.status === 'single') {
        const code = ['robe', 'hat', 'head'].indexOf(sources[0].group) + 1
        assert.ok(code > 0)
        masks[frame - 1][q] = code
      }
    }
    const frames = traceSurface(cache, world.camera, {
      size: 64,
      space: 'aligned',
      loop,
      points: 'groups',
      colorGroups: partition.regions,
      onCell,
    })
    const visible = pixels.reduce((v, data) => v + data.filter((a, i) => i % 4 === 3 && a).length, 0)
    assert.equal(seen, visible)
    const sum = (key) => frames.reduce((s, f) => s + f[key], 0)
    const count = (id) => frames.reduce((s, f) => s + (f.groups.find((g) => g.id === id)?.pixels ?? 0), 0)
    const result = {
      name,
      visible,
      robe: count('robe'),
      hat: count('hat'),
      head: count('head'),
      shared: sum('shared'),
      mixed: sum('mixed'),
      partial: sum('partial'),
      unassigned: sum('unassigned'),
      collisions,
      ambiguous,
    }
    assert.equal(sum('single') + result.mixed + result.partial + result.unassigned, visible)
    await onClip?.({ settings, world, cache, pixels, masks, frames, result })
    results.push(result)
  }
  return results
}

// A reference edit in the source, before voting. With the mage's white
// material each channel has the same lighting lookup, so swapping R and B
// commutes with lighting. Leave the PNG and all scene materials untouched.
export async function sourceProbe({ settings, world, cache, pixels, masks, result }) {
  world.scene.traverseVisible((o) => {
    if (o.isMesh) assert.deepEqual(o.material.color.toArray(), [1, 1, 1])
  })
  const layouts = cache.layouts.map((layout) => ({
    ...layout,
    batches: layout.batches.map((batch) => {
      const original = batch.sample
      function swap(a, b, c, r, u, w, tone) {
        const color = original(a, b, c, r, u, w, tone)
        const { x, y } = original.source(a, b, c, r, u, w)
        if (x >= 256 || y < 256 || y >= 512) return color
        return (color & 0xff00ff00) | ((color & 255) << 16) | ((color >>> 16) & 255)
      }
      swap.minified = original.minified
      return { ...batch, sample: swap }
    }),
  }))
  const run = await bakeCache({ ...cache, layouts }, world.camera, { ...settings, size: 64 })
  const changes = [0, 0, 0, 0]
  for (const [t, frame] of run.stable.frames.entries())
    for (const [q, color] of frame.pixels.entries()) {
      const base = pixels[t].readUInt32LE(q * 4)
      assert.equal(base >>> 24, color >>> 24)
      if (color !== base) changes[masks[t][q]]++
    }
  const [other, robe, hat, head] = changes
  return { name: result.name, robe, hat, head, other }
}
