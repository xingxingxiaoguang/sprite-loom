// Offline ablation viewer. Ship only the evidence for the selected
// projection, never the mesh, texture or a previous output atlas.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { resolveInput } from '../../scripts/cli/sources.js'
import { planProject } from '../../src/inputs/project.js'
import { makeScene } from '../../src/bake.js'
import { captureGeometry } from '../../src/inputs/cache.js'
import { colorStyle, surfaceGraph } from '../../src/pipeline/redraw/paint.js'

const [source, destination] = process.argv.slice(2)
const task = JSON.parse(readFileSync(source))
const project = task.actors?.[0]?.project
if (task.actors?.length !== 1 || !task.layers || !project?.source?.startsWith('library:'))
  throw Error('试调页示例使用一个库内角色和 layers')
const {
  options: { file },
} = await resolveInput(project, dirname(resolve(source)))
const plan = await planProject(project, file)
if (!plan.ok || plan.views.length !== 1) throw Error('需要预检通过的单向工程')
const style = colorStyle(task)
const clips = []
for (const { id, clipIndex, frames, plan: timeline } of plan.actions) {
  const world = await makeScene({
    model: 'glb',
    action: 'motion',
    file,
    frames,
    clipIndex,
    timeline,
    loop: timeline.loop,
    size: plan.size,
    framing: plan.views[0].framing,
  })
  const graph = surfaceGraph(captureGeometry(world, frames), world.camera, plan.size, style, timeline.loop)
  graph.nodes = graph.nodes.map(({ q, t, area, depth, light, votes }) => ({
    q,
    t,
    area,
    depth,
    light,
    votes: Array.from(votes),
  }))
  graph.slots = graph.slots.map((a) => Array.from(a))
  const data = gzipSync(JSON.stringify(graph)).toString('base64')
  clips.push({ id, ends: timeline.endsUs, loop: timeline.loop, data })
}
const entry = fileURLToPath(new URL('./layer-worker.js', import.meta.url))
const result = await build({
  configFile: false,
  logLevel: 'error',
  build: { write: false, lib: { entry, name: 'layerWorker', formats: ['iife'] } },
})
const worker = (Array.isArray(result) ? result[0] : result).output.find((x) => x.type === 'chunk').code
const page = readFileSync(new URL('./layer-lab.html', import.meta.url), 'utf8')
const payload = JSON.stringify({ worker, task, clips, size: plan.size, outline: plan.outline }).replaceAll(
  '<',
  '\\u003c',
)
writeFileSync(
  destination,
  page.replace('__DATA__', () => payload),
  { flag: 'wx' },
)
