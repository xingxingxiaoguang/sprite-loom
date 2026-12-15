# 原生尺度下的像素布局研究

2026-12-16 · 基线 `a38ba0d` · [原生尺度](native-size.md) · [执行规则](../../PLAN.md#执行规则)

## 本轮问题

在有足够像素表现动作的条件下，光栅化和自动选色分别还保留了什么，局部决策需要哪些证据？首先判断三档比例中最影响辨识的现象。若仅有个别姿态或不能排除真实遮挡，保留自动成品，禁止据此引入移动、补色或跨帧保持。可验证布局决策与光栅化之间的数据边界，不把新画法直接打开。

固定[三档远行者](../../jobs/walk.json)，先用 4 头身，冻结观察项后核对 2.75 头身和原始比例。三者来自同一角色，作为交叉检查。以[尺寸工程](../../jobs/native-size.json)为起点只保留 Idle 和 Walk，首向偏航 −0.77、俯仰 0.09，128 格，按待机首姿几何高度校准到 90 px。每段 24 帧，原时钟，不改动作与默认风格。先看全身、脸与发缘、手与衣襟、腿部开合和落脚，再看局部来源。记录实际高度、选色变化、遮挡或未知情况、原 CLI 等待与内存。

不改变生产行为的试验以现有自动、扫描和标注为对照。若调整内部边界，原始、自动、加权成品与报告须可复现，原时钟、透明度和其他像素不变。不得增加默认光栅化次数，不保存整段子样本。若确有跨比例且排除真实遮挡的损伤，才选一类做有独立对照的下一轮。空间重排需要单独的目标格授权与退出条件。

4 头身首轮观察。原速能辨出手臂前摆、双腿交错、支撑脚与抬起脚。行走第 6 帧脸部有近似连在一起的深色笔画，第 12 帧手和衣襟分离，第 17 帧两靴在膝下短暂相接。固定这三个部位和对应时刻，核对其他比例及前后帧。投影相接不能单独判定为采样损伤。

三档的手脚在这些帧仍可辨。行走第 6 帧三档的眼部两块都贡献了原色。第 12 帧腰部同一金色源块 `3/5/2` 有可见样本却没有贡献原色，值得检验能否复用同一批证据做不同选择。这是看过三档后的追加试验，不作为新的留出。

**追加试验。** 只检验能否分开采样与布局。对照不干预、现有重要性投票和只在有可见来源的候选中试第二落点。腰部两个小色块仅允许替换它们各自衣料上的胜出色，禁止覆盖手、袖子或空白。加入眉眼相邻的冲突样例。所有比例共用权重 1、4、10 三档，使用已有扫描中衣料候选的票数范围。要求所有复放与独立重烘的选择和像素相同。只有现有策略被邻近冲突挡住、同一来源在其他格还有合格票且跨比例复现，才考虑将第二落点纳入产品。任何候选都不能改原自动输入或依靠上一帧画出不可见细节。

## 结论

**保留可重放的局部布局，生产继续用原有自动选色和可选权重。** 手脚没有找到跨比例且影响动作辨识的明确损伤。细节存在另外两种情形。金点能采到却没有胜出，这时加权有用。眼部已经胜出仍可能和眉部连成一笔，继续提高权重没有改变已有笔画的能力。这两种情况要分别验证。

这次从[光栅器](../../src/pipeline/render/raster.js)里分出[可见信息](../../src/pipeline/render/details.js)与[布局决策](../../src/pipeline/render/layout.js)。对同一姿态，先登记关心的源块，保留自动像素和局部记录。之后可单独重算哪些块参与、各自能替换谁、权重多少。未登记的部件要重新采集。混合运动组记为空，深度与运动组供诊断，未加入权重。详见[数据的范围与有效期](../architecture.md#从可见样本到像素布局)。

### 实际尺度与遮挡

| 比例 | 每单位像素 | 行走投影高度 | 成品行走高度 | 第 5 帧 | 第 12 帧 | 第 20 帧 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.75 头身 | 38.0651 | 88.53–90.22 | 88–90 | 0/21 | 21/25 | 0/25 |
| 4 头身 | 44.7219 | 88.16–90.32 | 88–91 | 0/45 | 38/44 | 0/38 |
| 原始比例 | 50.0695 | 87.87–90.42 | 88–91 | 0/50 | 43/49 | 0/51 |

三者待机首姿投影均为 90 px，待机成品非透明行高 90–91 px。后三列为行走时金点 A 的可见样本数除以单独投影样本数。在相同拟合和对齐下，把只含这一源块的三角面与全模型分别以 8 × 8 光栅化。第 5、20 帧的全部采样位置都由袖子 `0/1/1` 胜出。第 12 帧仍有大部分金点可见。不能把任意 `unseen` 都解释为被挡住，结论仅适用于核过的采样中心。

### 同一批证据能支持哪些选择

三档各 48 帧，六个标注同时登记。腰部两个金点只可落在各自获准的衣料上，眉眼只可落在脸部。权重 1 用于检查自动贡献，权重 4 与 10 为试验值。每格按最强候选能否严格胜过其他可见票来裁决。4 头身行走第 12 帧，金点 A 在 (61, 60) 得 15/64 票，权重 4 时 60 票胜过其余 49 票。

| 每档 48 帧 | A 有可见样本 | A 自动贡献 | A 在 4 倍下表达 | A 在 10 倍下表达 | 六块在 10 倍下的冲突次数 | 尚有第二落点 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.75 头身 | 46 | 0 | 0 | 46 | 0 | 0 |
| 4 头身 | 46 | 0 | 44 | 44 | 0 | 0 |
| 原始比例 | 46 | 0 | 23 | 45 | 67 | 1 |
| 合计 | 138 | 0 | 67 | 135 | 67 | 1 |

- **重要性有边界。** 4 头身第 6、19 帧没有合格的承接格。原始比例第 6 帧票数不足。两次真遮挡在三个比例的所有版本都没有补入 A。135 是该源块在样本中的表达帧数，未测辨识提升或审美偏好。
- **第二落点暂不进入生产。** 按标注与帧的组合计冲突。固定已经表达的笔画，在同源其他位置重新检查可见票、前景、授权、颜色差、权重和间距。只有原始比例行走第 19 帧眉部 `2/1/2` 可从冲突的 (67, 25) 改选 (68, 25)，支持从 27/64 变成 7/64，最低需 9 倍。相邻两帧没有这个机会。单帧多一个眉点有闪动风险。未试同时移动多个点或借用无此来源的格。
- **眼睛已经贡献原色仍需看结构。** 行走第 6 帧，三档均有两处眼部贡献。4 头身的一处眉在 (75, 30) 与 (76, 30)，眼在 (75, 31) 与 (75, 32)。沿 x=75 从上到下是 `#1c1610`、`#241a13`、`#241a13`。像素相邻且深浅很接近，来源计数无法判断能否看清眼神。下一项值得检验的假设是眉眼间的留白是否比补点更影响可读性。

### 一致性和成本

- 15 次工程交付覆盖自动、扫描与三档权重。改动前后的 175 个文件逐字节一致，含扫描局部图、工程、报告、时间表与图集。均无错误、警告或待裁决项。当前动作没有触发重拟合事件。复放在整段采样结束后执行，三档权重共 432 帧次的状态、改色记录与 RGBA 均匹配独立烘焙。浏览器对同一份输入再核 432 帧次，权重列逐格吻合，第二落点列只差上述一个像素。
- 每个工程两段 48 帧。macOS 本机用 `/usr/bin/time -l` 包住 Node CLI 单次运行，基线自动 1.16–1.22 秒、峰值 RSS 152–157 MiB，拆分后 1.16–1.17 秒、154–157 MiB。拆分前后含权重的独立工程分别为 1.72–1.75、1.72–1.76 秒。未做多轮性能排名。
- 仅计六处标注在 24 帧上的布局与按需复制颜色，每段遍历 1 至 64 倍、重复五轮，每次整段均值约 0.21–0.39 毫秒。每段记录按 `{n,sources:[...sources]}` 序列化为 26,488–71,275 字节，另需自动像素与遮罩。未含采样、复核、描边、打包与浏览器显示。生产只消费当帧，未引入整段缓存或长期文件格式。
- 通过 105 项无库测试、29 项带库测试、默认构建、175 组规格与形变、48 组起点、148 个库条目各抽一段。未做全库重烘、独立角色留出、人工盲评或真实闭眼验收。

## 复验

在[已初始化资产库](../init.md)的仓库根目录执行。生成新目录，按比例、动作和权重打印可见帧、表达帧、冲突和第二落点数。另打印三帧单独投影范围内的胜出来源。未启用时间遮罩和描边，复放仅覆盖这个固定条件。无库可运行 `node --test tests/unit/details.test.js`，含可见点、遮挡、贴图、混合运动组、授权、复用工作区和旧色保护。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, mkdirSync, mkdtempSync} from 'node:fs'
import {makeScene} from './src/bake.js'
import {resolveInput} from './scripts/cli/sources.js'
import {captureGeometry} from './src/inputs/cache.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
import {detectPulses} from './src/pipeline/motion/recovery.js'
import {cacheRaster, depthEpsilon} from './src/pipeline/render/raster.js'
import {applyLayout, adjacent, minimumWeight, eligibleCells} from './src/pipeline/render/layout.js'
import {paint} from './src/pipeline/render/output.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'

const read = f => JSON.parse(readFileSync(f))
mkdirSync('assets/runs', {recursive:true})
const dir = mkdtempSync('assets/runs/pose-')
console.log(dir)
const gold = '3/5/2'
const tags = [
  [gold,'3/4/4','3/4/5','3/4/6'], ['3/5/0','3/4/0','3/4/1','3/4/2'],
  ['2/1/1','2/0/0'], ['2/1/2','2/0/0'], ['2/2/0','2/0/0'], ['2/2/1','2/0/0']
]
function run(job, ...output) {
  const r = JSON.parse(execFileSync(process.execPath, ['scripts/cli/spriteloom.js','project','-',...output],
    {input:JSON.stringify(job)}))
  assert.deepEqual(r.errors,[])
  if (output.length) assert.deepEqual([r.warnings,r.queue],[[],[]])
  return r
}
// 同一套顶点和运动补偿。只保留金点的三角面，不能重算 fit。
function occlusion(cache, fit, camera, n) {
  const layouts = cache.layouts.map(m => ({...m, batches:m.batches.flatMap(b => {
    const triangles = []
    assert.ok(!b.sample)
    for (let i=b.start; i<b.start+b.count; i+=3)
      if (b.source.tag(i) === gold) triangles.push({...b,start:i,count:3})
    return triangles
  })}))
  const solo = cacheRaster({...cache,layouts},fit,camera,n,8)
  const all = cacheRaster(cache,fit,camera,n,8)
  for (const t of [4,11,19]) {
    solo.project(t)
    all.project(t)
    solo.raster(true, ({grid:s}) => all.raster(true, ({grid:g}) => {
      const counts = {}
      for (let i=0; i<s.faces.length; i++) if (s.faces[i]) {
        assert.ok(g.faces[i] && g.depth[i] >= s.depth[i]-depthEpsilon)
        const id = g.tags[i]
        counts[id] = (counts[id] ?? 0)+1
      }
      console.log('Walk',t+1,counts)
    }))
  }
}
for (const id of ['medium','short','tall']) {
  const job = read('jobs/native-size.json'), path = dir+'/'+id, n = job.size
  job.source = read('jobs/walk.json').clips.find(c => c.id === id).source
  job.actions.length = 2
  const view = run(job)
  job.pixelsPerUnit = 90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
  const {framing,views} = run(job,path)
  console.log(id,job.pixelsPerUnit,views[0].projected[1].height)
  run({...job,details:'scan'},path+'-scan')
  const atlas = p => readFileSync(p+'/game/atlas.png')
  assert.ok(atlas(path).equals(atlas(path+'-scan')))
  const base = readActionSet(path+'/game')
  const variants = [1,4,10].map(weight => {
    const pins = tags.map(([detail,...over]) => ({detail,over,weight}))
    const details = {sourceHash:framing.sourceHash,pins}, out = path+'-w'+weight
    const report = run({...job,details},out)
    const pack = readActionSet(out+'/game')
    assert.deepEqual(pack.manifest,base.manifest)
    return {details,pack,report}
  })
  for (const {id:clip,clip:name} of job.actions) {
    const {options} = await resolveInput({source:job.source,clip:name},process.cwd())
    const details = variants[2].details
    const w = await makeScene({...options,frames:24,size:n,loop:true,framing,details})
    const cache = captureGeometry(w,24), fit = fitRegions(cache,w.camera,n)
    assert.deepEqual(detectPulses(cache,w.camera,n).detected,[])
    if (clip === 'walk') occlusion(cache,fit,w.camera,n)
    const pass = cacheRaster({...cache,details},fit,w.camera,n,4), frames = []
    for (let t=0; t<24; t++) {
      pass.project(t)
      pass.raster(true, ({automatic,layout}) => frames.push({
        layout,color:automatic.color,mask:Uint8Array.from(automatic.cover,x => x>=0.5)
      }))
    }
    for (const {details:{pins},pack,report} of variants) {
      const result = report.details.find(d => d.id === clip)
      let visible=0, shown=0, conflicts=0, alternatives=0
      for (const [t,{layout,color,mask}] of frames.entries()) {
        const f = base.action(clip).frames[t]
        const check = (plane,p) => assert.ok(Buffer.from(paint(plane,mask,n,false).buffer).equals(p.pixels(f)))
        check(color,base)
        const next = applyLayout(color,layout,pins)
        check(next.color,pack)
        const {status,edits} = next.details
        assert.deepEqual(status,result.status[t])
        assert.deepEqual(edits,result.edits[t])
        if (layout.sources.get(gold).total) visible++
        if (['changed','kept'].includes(status[0])) shown++
        const used = [...layout.sources.values()].flatMap(s => s.kept ?? []).concat(edits.map(e => e.y*n+e.x))
        for (const [i,p] of pins.entries()) if (status[i] === 'conflict') {
          conflicts++
          const choices = eligibleCells(layout.sources.get(p.detail),p.over)
          const alt = choices.filter(c => minimumWeight(c)<=p.weight && !used.some(q => adjacent(c.q,q,n)))
          if (alt.length) {
            alternatives++
            console.log('备选',id,clip,t+1,p.detail,alt.map(c => [c.q,c.hits]))
          }
        }
      }
      console.log(clip,pins[0].weight,visible,shown,conflicts,alternatives)
    }
  }
}
JS
```
