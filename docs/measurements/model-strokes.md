# 用模型位置重画两笔

## 事先约定

基线 `be68179`。上轮的投票前查询找到了眉眼间隔，但在正装女士出拳时没有可靠的跨帧连接。按用户提出的方向，试验直接从模型形状、姿态与材质画出一组笔画。要判断放开同格投票限制能否带来额外的表达空间，同时避免把两种画法反复切换。仅生成研究对照，不改交付。

- 沿用[已核对的几何来源](feature-gap.md#复验)。各角色只选一次画面靠右的上笔、下笔与承接面。开发用正装女士 Punch_Right，另查她的 Wave 和 4 头身远行者的 Punch_Right、Wave。128 格、Idle 首姿高 90 px，每段 24 帧，原速。保持取景、运动拟合和所有其他三角面不变。先看自动版，比较原位和原速。
- A 为原版。临时从几何中去掉两笔，重算真实底图。以两块投影包围盒中心为锚，上笔宽两格，下笔宽一格，对齐其中一列，中间留一行底色。使用两块各自的材质本色，围绕下笔就近枚举位置，两笔中心各自最多偏离投影中心 1.5 格。B 要求各落点原来采到对应笔画，C 允许在承接面重新落笔，其余规则相同。这是一次风格选择，只验证这一种构图。
- 原姿态必须能看到两笔，中心纵向距离至少一格。笔画与留白位置均须有超过一半的底图样本来自承接面。原有其他来源胜出的格不可改，透明度不变。无法安全表达时逐帧退回 A。报告可画帧、新增位置、改动格数、画法切换、姿态遮挡与成本。若出现单帧切换、画坏表情、发缘或遮挡，即使有更多空间也不推广。未据此授权自动选择笔画或改画其他区域。

## 逐帧按中心距离裁决

两种画法在正装女士两段 48 帧都没有落笔。出拳 2 帧至少一笔不可见，余下 46 帧屏幕纵距都不足一格。第 12 帧两笔中心 y 为 30.613 和 31.249。4 头身远行者出拳两版均可画 2 帧，恰为第 11、12 帧。挥手两版均可画 11 帧，发生 6 次画法切换。原条件下放开格内命中没有新增可画帧，保留反例，不推广。

### 改用模型检验的独立探索

屏幕中心距离不能充当闭眼信号。正装女士两笔在有可见间隙的姿态下也会被排除。保留前一版作对照，另查两笔全部顶点是否在连续三维姿态中保持刚性关系。对每个动作比较所有选中顶点对的三维距离与首姿差异，容忍 0.001 个目标像素的数值误差。只有整段保持刚性才开放该版本。仍要求两笔当帧可见、上下次序成立，保持原底图、承接面、落笔范围和造型不变。单列同格限制与放开后的区别。此处已看过四段，只有机制验证价值。刚性不能证明作者希望这样画，也无法识别模型没有表达的眨眼。比较画法切换和新增跨格笔画，不靠放宽前一版的验收条件宣布成功。

## 结果与裁决

**允许在没有本笔样本的格子上落笔确实有用。逐帧切换画法未通过。** 保留[研究夹具](../../tests/fixtures/model-strokes.js)和对照数据的生成方法，生产管线仍交付 A。两人的四段动作中，三维距离的最大变化小于 0.000005 个目标像素。此结论限于选定的两块几何。

正装女士出拳第 12 帧，A 的 (68, 30) 与 (68, 31) 都是 `#31251c`。尽管[可见性扫描](bands.md#实际动作)能查到夹在中间的肤色，B 没有满足条件的位置。C 在 (67, 30) 和 (68, 30) 画上笔，从去掉两笔的底图恢复 (68, 31) 的 `#cead86`，在 (68, 32) 画下笔。该格原来没有眼部样本。共改三格，放大可见眉眼间隔，也改变了脸上笔画的比例。只选了画面靠右的一组，没有联动另一侧或校正整张脸。

每段 24 帧。“切换”按动作内部相邻两帧从落笔到退回 A 或相反计一次，不跨首尾。“可见时切换”要求相邻两帧两笔均有样本。新增落点只计 C 所用的三格中原先完全没有对应笔画样本的格，跨帧重复计数。实际改格包含去除原笔画和补底色。可画帧数只衡量约束允许的范围。

| 角色与动作 | B 可画 / 切换 | C 可画 / 切换 | C 可见时切换 | C 新增落点 | C 实际改格 | C 未画原因 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 正装女士出拳 | 2 / 4 | 9 / 12 | 10 | 11 | 34 | 空间 9，其他来源 2，不可见 2，轮廓 2 |
| 正装女士挥手 | 0 / 0 | 6 / 8 | 8 | 9 | 26 | 空间 13，其他来源 5 |
| 4 头身远行者出拳 | 19 / 6 | 20 / 4 | 3 | 4 | 101 | 其他来源 1，不可见 1，轮廓 2 |
| 4 头身远行者挥手 | 11 / 6 | 11 / 6 | 6 | 8 | 48 | 其他来源 1，轮廓 12 |
| 共 96 帧 | 32 / 16 | 46 / 32 | 27 | 32 | 209 | 50 帧退回原版 |

按原速看，正装女士出拳第 12–13 帧能看到分开的笔画，第 14 帧受遮挡，第 15 帧重新落笔，第 16 帧明明两笔都有样本却又退回 A。切换次数不能等同于可感知的闪烁次数。去掉一笔无可见样本的帧，四段分别得到长度 13、7、2 / 24 / 14、9 / 24 的七个连续区间。只有远行者出拳开头 14 帧每帧都放得下 C。因此单纯要求全段能画才接受，会让正装女士全部退回 A。

下一轮只检验整段选择一次更紧凑的画法。将上笔也缩为一格，保留间隔和下笔。对照 A 和整段均能画的原造型，沿用遮挡、承接面和运动范围限制。先问能否在原来无解的区间连续表达并保留眉眼区别，再看未调角色和动作。若需要盖住其他来源、牺牲真实表情、出现新跳动或仍需逐帧换版，停止推广。

### 成本与边界

两套工程均无错误、警告或待决事件。96 帧原图逐格匹配，所有改格前后均不透明。浏览器对照核对三版共 288 个显示帧。复验含取景标定、工程交付和两种条件下重算，两次实测分别为 6.83 秒与 4.61 秒，峰值 RSS 约 207 与 226 MiB。新目录复跑的两张图集与八份逐帧 JSON 逐字节相同。未计人工选源和复核工时。刚性诊断遍历全部顶点对，仅适合小块几何。

每人使用一组预先核对的上笔、下笔和承接面标签，无逐帧标注。分隔带扫描独立于这组输入，不能自动决定哪两笔是眉眼。只验证同系列、无贴图角色的一侧与两个单次动作，未验证真实眨眼、双侧协调、循环、跨风格迁移或人评。

## 复验

无库运行 `node --test tests/unit/model-strokes.test.js`。有库在仓库根目录运行下列命令。首行给出新的输出路径。每行统计依次是角色、动作、是否改用三维刚性、画法、逐帧落笔标志、可画帧、原格没有对应笔画样本的落点数、相对 A 实际改变的格数与切换次数。每个动作的 `.screen.json` 保留第一版，另一个 JSON 为刚性探索。按帧读回原图再应用 `local.edits` 或 `free.edits` 中的 `[y * 128 + x, RGBA 小端整数]` 即可播放对照。无改动时保留原帧。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
import {cacheRaster} from './src/pipeline/render/raster.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'
import {modelStrokes} from './tests/fixtures/model-strokes.js'

mkdirSync('assets/runs',{recursive:true})
const dir=mkdtempSync('assets/runs/model-strokes-')
console.log(dir)
const read=p=>JSON.parse(readFileSync(p))
const cli=(cmd,job,...args)=>JSON.parse(execFileSync(process.execPath,
  ['scripts/cli/spriteloom.js',cmd,'-',...args],{input:JSON.stringify(job),maxBuffer:16777216}))
for(const name of ['womgl-formal','womgl-adventurer-4']){
  const job=read('jobs/native-size.json')
  job.source='library:'+name
  job.actions.length=2
  const view=cli('project',job)
  assert.deepEqual(view.errors,[])
  job.pixelsPerUnit=90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
  job.framing=cli('project',job).framing
  delete job.pixelsPerUnit
  job.actions=[{id:'punch',clip:'Punch_Right',loop:false},{id:'wave',clip:'Wave',loop:false}]
  const path=dir+'/'+name
  const r=cli('project',job,path)
  console.log(name,r.errors,r.warnings,r.queue,r.framing.sourceHash)
  assert.deepEqual([r.errors,r.warnings,r.queue],[[],[],[]])
}

for(const [name,pair] of [['womgl-formal',['0/1/0','0/1/1','0/0/0']],['womgl-adventurer-4',['2/1/1','2/2/0','2/0/0']]]){
  const path=dir+'/'+name
  const {source,size:n,framing,actions}=read(path+'/author/project.json')
  const pack=readActionSet(path+'/game')
  for(const {id,clip,loop} of actions){
    const {options}=await resolveInput({source,clip},process.cwd())
    const w=await makeScene({...options,size:n,frames:24,framing,loop,details:'scan'})
    const c=captureGeometry(w,24),fit=fitRegions(c,w.camera,n)
    for(const rigid of [false,true]){
      const pass=cacheRaster(c,fit,w.camera,n,4),redraw=modelStrokes(c,fit,w.camera,n,pair,rigid)
      const rows=pack.action(id).frames.map((frame,t)=>{
        const rgba=pack.pixels(frame)
        pass.project(t)
        let row
        pass.raster(true,obs=>{
          const s=obs.automatic
          for(let q=0;q<n*n;q++)assert.equal(rgba.readUInt32LE(q*4),s.cover[q]>=.5?s.color[q]:0)
          row=redraw(t,obs)
          for(const k of ['local','free'])for(const [q,rgb] of row[k]?.edits??[]){
            assert.equal(rgba[4*q+3],255)
            assert.equal(rgb>>>24,255)
          }
          if(row.local)assert.ok(row.free)
        })
        return row
      })
      for(const key of ['local','free']){
        const flags=rows.map(r=>r[key]?1:0)
        const sum=field=>rows.reduce((n,r)=>n+(r[key]?.[field].length??0),0)
        console.log(name,id,rigid,key,flags.join(''),flags.filter(Boolean).length,sum('moved'),sum('edits'),
          flags.slice(1).filter((v,i)=>v!==flags[i]).length)
      }
      console.log(rows.reduce((s,r)=>{const k=r.reason??'draw';s[k]=(s[k]??0)+1;return s},{}))
      const visible=rows.map(r=>r.reason==='hidden'?'H':r.free?'Y':'.').join('').split('H').filter(Boolean)
      console.log('change',rows[0].change,'visible runs',visible,'changes within runs',
        visible.reduce((n,s)=>n+[...s.slice(1)].filter((v,i)=>v!==s[i]).length,0))
      writeFileSync(path+'/'+id+(rigid?'.json':'.screen.json'),JSON.stringify(rows))
    }
  }
}
JS
```
