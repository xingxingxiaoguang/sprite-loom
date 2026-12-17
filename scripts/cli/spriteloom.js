import { bakeJobs, decide } from './jobs.js'
import { runProject, reviseProject } from './project.js'
import { redrawJob } from './redraw.js'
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
    'redraw <task.json|-> <new-directory>',
    'trace <job.json|->',
    'bake <jobs.json|-> <new-directory>',
    'decide <run-directory> <new-directory> <id:event=choice> ...',
  ],
  example: 'npm run -s loom -- bake jobs/demo.json assets/runs/demo',
  project: {
    example: 'jobs/action-set.json',
    source: 'file.glb 或 library:<id>',
    pixelsPerUnit: '每个模型单位的原生像素数，省略时自动适配。预检 views[].projected 查看各动作投影宽高',
    fourViews: 'jobs/fox.json 或 jobs/flight.json，direction.ids 按 yaw 递增 90°',
    details:'填 scan 在 author/details.html 查看丢失的小色块，按源块选择后用 revise 重烘',
    layout: ['grid', 'rows', 'trim'],
    preflight: '省略输出目录只做预检',
    output: 'game/ 可独立分发，author/ 保存本机工程与复核证据',
    edits: [
      { type: 'lock' },
      { type: 'details', details: 'scan' },
      { type: 'hold', id: 'punch', frame: 15, addUs: 120000 },
      { type: 'poses', id: 'pose', sourceSeconds: [0] },
      { type: 'choice', id: 'bend', direction: 'main', event: 1, choice: 'base' },
      { type: 'undo' },
      { type: 'redo' },
    ],
    timing: 'loop 必填，可指定 sourceSeconds、durationsUs 或单次 includeEnd',
  },
  redraw: '实验性整段重画，示例 jobs/redraw.json。compare 增加对照。用 jobs/redraw-layers.json 分开控制几何、平涂和三档光照。可给 palette 或按 jobs/redraw-art.json 指定 ramps。',
  trace: {
    visibility: 'jobs/visibility.json 固定目标落点，比较运动补偿前后可见样本和遮挡来源',
    bands: 'jobs/bands.json 从无贴图 GLB 的可见子样本查分隔带与相邻帧对应，仅支持 aligned',
    groups: 'jobs/group-trace.json 按帧统计色组。colorGroups 可用相对路径或含 sourceHash、regions 的对象',
    detail: '用 points 指定局部位置并开启 votes，查看精确票的源网格、贴图坐标和色组',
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
  if (command === 'redraw' && args.length === 2) return redrawJob(...args)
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
