import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// CLI tools run from the package root. init builds in its own temporary tree.
export const sourceDir = resolve('assets/sources')
export const sourceZip = resolve('assets/spriteloom-sources.zip')
export const output = resolve(process.env.SPRITELOOM_OUTPUT || 'assets/generated')
export const library = output + '/public/library/'
export const reports = output + '/reports'
export const catalog = JSON.parse(readFileSync(new URL('./sources.json', import.meta.url)))

const packs = JSON.parse(readFileSync(new URL('./motions.json', import.meta.url)))
for (const entry of catalog) {
  if (!entry.motionPack) continue
  const pack = packs.find((p) => p.id === entry.motionPack)
  if (!pack) throw Error('Unknown motion pack: ' + entry.motionPack)
  entry.motionPack = pack
  entry.actions.push(...pack.sets.flatMap((set) => set.actions))
  if (new Set(entry.actions).size !== entry.actions.length) throw Error('Duplicate clip: ' + entry.id)
}
