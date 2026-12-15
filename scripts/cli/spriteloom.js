import { bakeJobs, decide } from './jobs.js'
import { runProject } from './project.js'
import { traceJob } from './trace.js'
import { list, inspect } from './sources.js'
import { defaults, format, sizes, frameCounts } from '../../src/settings.js'

const [command = 'help', ...args] = process.argv.slice(2)
const help = {
  commands: [
    'list [filter]',
    'inspect <file.glb>',
    'project <project.json|-> [new-directory]',
    'trace <job.json|->',
    'bake <jobs.json|-> <new-directory>',
    'decide <run-directory> <new-directory> <id:event=choice> ...',
  ],
  example: 'npm run -s loom -- bake jobs/demo.json assets/runs/demo',
  project: {
    example: 'jobs/action-set.json',
    source: 'file.glb',
    preflight: '省略输出目录只做预检',
    lock: '把预检的 framing 写回工程',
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
