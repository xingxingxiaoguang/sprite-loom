import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { readGLB } from '../../src/inputs/glb.js'
import { catalog, library, sourceDir } from '../../scripts/library/paths.js'
import { list } from '../../scripts/cli/sources.js'

test('all shared motion tracks match the original donor, including bone names, times and values', async () => {
  const targets = catalog.filter((entry) => entry.motionPack)
  assert.equal(targets.length, 8)
  const pack = targets[0].motionPack
  const bytes = readFileSync(join(sourceDir, pack.relative))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pack.sourceHash)
  const files = unzipSync(bytes, { filter: (f) => pack.sets.some((s) => f.name === s.file) })
  const originals = new Map()
  for (const set of pack.sets) {
    const donor = await readGLB(new Uint8Array(files[set.file]).buffer)
    for (const name of set.actions) originals.set(name, donor.animations.find((a) => a.name === name))
  }
  assert.equal(originals.size, 15)
  const index = JSON.parse(readFileSync(join(library, 'index.json')))
  for (const { id } of targets) {
    const glb = await readGLB(new Uint8Array(readFileSync(join(library, id + '.glb'))).buffer)
    const entry = index.find((e) => e.id === id)
    assert.equal(entry.clips.filter((c) => c.motionUrl === pack.url).length, originals.size)
    for (const [name, original] of originals) {
      const i = entry.clips.findIndex((c) => c.name === name)
      assert.equal(entry.clips[i].motionUrl, pack.url)
      const clip = glb.animations[i]
      assert.equal(clip.name, name)
      assert.equal(clip.duration, original.duration)
      assert.deepEqual(clip.tracks, original.tracks, id + ' ' + name)
    }
  }
})

test('the CLI can find clips from both animation libraries and the new characters', () => {
  const fishing = list('钓鱼').sources
  assert.equal(fishing.length, 8)
  assert.ok(fishing.every((e) => e.clips.includes('Fishing_Cast') && e.clips.length === 4))
  assert.deepEqual(list('游泳').sources.map((s) => s.source), ['library:ual-mannequin'])
  assert.ok(list('通用动作人偶').sources[0].clips.includes('Swim_Idle_Loop'))
  assert.ok(list('精灵').sources.some((s) => s.source === 'library:misc-elf' && s.clips.includes('Walk_Carry')))
})
