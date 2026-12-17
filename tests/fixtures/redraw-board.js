// Pair only identical projects and clocks. All three rows use the original
// packed frames. No resampling and no new source bake to build the board.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const [main, transfer, art, dest] = process.argv.slice(2)
function load(folder) {
  const stats = JSON.parse(readFileSync(join(folder, 'stats.json')))
  const page = readFileSync(join(folder, 'review.html'), 'utf8')
  const { gallery } = JSON.parse(page.match(/const \{ palette, gallery \} = (\{.*\})\n/)[1])
  return stats.actors.map((actor, i) => ({ ...actor, packs: gallery[i].packs }))
}
const variants = load(art)
const actors = [...load(main), ...load(transfer)].map(({ id, title, project, packs }) => {
  const other = variants.find((a) => a.id === id)
  assert.deepEqual(other.project, project)
  assert.deepEqual(other.packs.base, packs.base)
  return { title, versions: [packs.base, packs.joint, other.packs.joint] }
})
const json = JSON.stringify(actors).replaceAll('<', '\\u003c')
const html = readFileSync(new URL('./redraw-board.html', import.meta.url), 'utf8')
writeFileSync(
  dest,
  html.replace('__ACTORS__', () => json),
  { flag: 'wx' },
)
