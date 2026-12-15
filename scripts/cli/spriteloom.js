import { bakeJobs, decide } from './jobs.js'
import { runProject, reviseProject } from './project.js'
import { traceJob } from './trace.js'
import { list, inspect } from './sources.js'
import { defaults, format, sizes, frameCounts } from '../../src/settings.js'

const [command = 'help', ...args] = process.argv.slice(2)
const help = {
  commands: [
    'list [filter]',
    'inspect <file.glb>',
    'project <project.json|-> [new-directory]',
    'revise <previous-directory> <edit.json|-> [new-directory]',
    'trace <job.json|->',
    'bake <jobs.json|-> <new-directory>',
    'decide <run-directory> <new-directory> <id:event=choice> ...',
  ],
  example: 'npm run -s loom -- bake jobs/demo.json assets/runs/demo',
  project: {
    example: 'jobs/action-set.json',
    source: 'file.glb 或 library:<id>',
    fourViews: 'jobs/fox.json 或 jobs/flight.json，direction.ids 按 yaw 递增 90°',
    layout: ['grid', 'rows', 'trim'],
    preflight: '省略输出目录只做预检',
    output: 'game/ 可独立分发，author/ 保存本机工程与复核证据',
    palette: '预检查 materials。按材质序号换显示色，贴图须指定精确源色 texel。entries 为空可清除整张色表',
    edits: [
      { type: 'lock' },
      { type: 'palette', entries: [{ material: 0, texel: '#544f7e', color: '#f26a35' }] },
      { type: 'hold', id: 'punch', frame: 15, addUs: 120000 },
      { type: 'poses', id: 'pose', sourceSeconds: [0] },
      { type: 'choice', id: 'bend', direction: 'main', event: 1, choice: 'base' },
      { type: 'undo' },
      { type: 'redo' },
    ],
    timing: 'loop 必填，可指定 sourceSeconds、durationsUs 或单次 includeEnd',
  },
  defaults: { ...format, ...defaults },
  sizes,
  frames: '正整数',
  framePresets: frameCounts,
  sources: ['sample:<model>', 'library:<id>', 'relative/path.glb'],
  job: { defaults: { source: 'sample:sprout' }, clips: [{ id: 'face', action: 'duet' }] },
  decisions: ['candidate', 'base', 'auto'],
  guide: 'docs/ai-workflow.md',
}
async function run() {
  if (['help', '--help', '-h'].includes(command)) return help
  if (command === 'list' && args.length <= 1) return list(...args)
  if (command === 'inspect' && args.length === 1) return inspect(args[0])
  if (command === 'project' && (args.length === 1 || args.length === 2)) return runProject(...args)
  if (command === 'revise' && (args.length === 2 || args.length === 3)) return reviseProject(...args)
  if (command === 'trace' && args.length === 1) return traceJob(args[0])
  if (command === 'bake' && args.length === 2) return bakeJobs(...args)
  if (command === 'decide' && args.length >= 3) return decide(args[0], args[1], args.slice(2))
  throw Error('用法错误。可用命令 ' + help.commands.join(' | '))
}

try {
  const result = await run()
  console.log(JSON.stringify(result))
  if (result.ok === false) process.exitCode = 1
} catch (err) {
  console.log(JSON.stringify({ ok: false, error: err.message }))
  process.exitCode = 1
}
