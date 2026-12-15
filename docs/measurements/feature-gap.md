# 眼睛有颜色，眉眼之间还有空隙吗

2026-12-16 · 基线 `fa15f58` · [上轮观察](pose-layout.md) · [执行规则](../../PLAN.md#执行规则)

## 要裁决的事

合理站姿高度下，近色的两个部件还在，却可能彼此粘连。先核对角色本身投影、运动补偿和像素选色分别保留了什么。对照是保留自动成品。若两名角色在原速都反复出现可见间隙丢失，才试验在明确授权的部件间保留留白。若证据仅限个别帧、接触本就存在、与真实表情或遮挡难区分，或另一角色不复现，则停在诊断。不能用相邻次数单独代替可读性。

用[4 头身远行者](../../jobs/walk.json)行走第 6 帧 (75, 30–32) 与前后帧开发。固定判据后，在相同方法下验证[正装女士](../../jobs/native-size.json)。两者都已在其他试验中看过，此次只留出后者的新测量。分别以 Idle 首姿几何高 90 px 标定，128 画幅、偏航 −0.77、俯仰 0.09、Idle 与 Walk 各 24 帧，原时钟和自动风格。先看原速成品，再看来源。双眼分别跟踪，以参考姿态的来源、位置与形状配对，全段不换标。

按眼眉对记录自动颜色的实际贡献者，区分共格、上下左右相邻、分开及缺笔。局部查更密的同姿态可见样本，区分真实相接、间隔中有其他遮挡、连续肤色和证据不足。对照有无运动补偿、基础密度与更密采样。保留脸形、轮廓、头发、其他笔画、时长、原速动作，不为得出结论更换动作或角度。记录局部诊断的等待与内存，先做只读试验，不加默认计算。

## 交叉核对前冻结

4 头身第 6 帧，画面靠右一组近色竖笔里有眉和眼，另一组也相邻。原速能读出走路和脸朝向，眉眼像一整笔，看不出独立的眉形。放大后两边的投影关系不同。用下列同一方法对照两人。

- 先在待机首帧以源几何配对。只认胸像范围内已确认的眉、眼和脸部本色，忽略临近毛发或其他深色块的猜测。按上眉、下眼，视图侧别分别计数。成品以自动胜出色的精确贡献者为准。共格优先于四邻接，缺任一来源单列。只看这个视角。
- 面部两个源块投影包围盒内，任何上下左右直接接触优先判相接。对于两块共同占到的每一细列，最下眉与最上眼之间必须有至少一个可见肤色样本，全部来自声明的脸部，且存在横贯共同列的八邻接肤色路径。断列、顺序反转、无共同列或有其他来源时不推定间隙。记录最窄列的垂直跨度。相接或间隔指当前可见样本，不能证明曲面之间的三维距离。
- 四档局部采样为 4、8、16、32。另用 64 作独立密度复查。无补偿和有补偿各自 32、64 都有连续间隙，且两笔仍在成品共格或四邻接，才记为稳定丢失。区别基础 4 档已接触和基础格仍有间隙。各档只取当帧深度胜者。检查反方向误差，即原本接触的细节在成品被分开。
- 两人都出现上述损伤且原速能看到眉眼粘连，才查是否能以极低成本留一格。先算可能性的上限，保持两笔各自至少一个原色贡献格、原有轮廓与其他区域不变。只考虑当帧同格确有脸部样本的位置。无解时不放宽，不能为拆开笔画抹掉整眼或整眉。不能连续读清时不纳入生产。

**追加只读诊断。** 严格条件下正装女士有 16 例共格。看到行走第 6 帧的眼睛只有边缘少量票落入该格，追加检查这 16 例中，眼部可见样本最多的格有没有贡献眼部原色。并列时任意一个最多的格有贡献就算命中。只比较 4、32 与 64 档中的可见眼部样本分布，不筛选承接面或改变标注。这个解释性检查不能推断获准落笔或可辨识度。

## 裁决

**保留成对来源的只读诊断，停止在两笔之间自动挖空。** 两个来源的 `kept` 都为真时，成品仍可能只有同一个深点。远行者的困难是间隙两侧有两笔，但中间那一格最像眼睛。正装女士的困难是同一个格子替两笔作了贡献。它们需要不同的处理。下面的计数验证表达结构，尚无人工偏好结论。

### 从哪里丢失

投影高度恰为 90 px 时，远行者和正装女士每单位分别为 44.7219 与 49.6089 像素。正装女士原速能看出红发与脸的方向，靠右的一笔经常只能读作一个深点。另一侧紧贴头发。所有配对都按待机首姿几何范围核对，画面右侧的眉和眼分别在上、下。远行者眉横宽 2.86 格、眼高 2.24 格，正装女士分别为 1.79 与 1.40 格。双方眉眼之间最窄的间隔远小于一格。

每行记录一个视图侧别在 24 帧中的情况。两人、两动作、两侧共 192 个“部件对 × 帧”样本。下表列出画面右侧。间隙需同时满足前述四重核对。满足间隙且自动成品相邻或共格的样本才计入丢失。

| 角色和动作 | 高密度有间隙 | 自动相邻 | 自动共格 | 成品缺笔 | 成品分开 | 确认丢失 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 远行者待机 | 24 | 24 | 0 | 0 | 0 | 24 |
| 远行者行走 | 23 | 24 | 0 | 0 | 0 | 23 |
| 正装女士待机 | 24 | 0 | 0 | 24 | 0 | 0 |
| 正装女士行走 | 22 | 0 | 17 | 6 | 1 | 16 |

画面左侧没有符合条件的丢失。远行者左侧待机全部相邻，行走有 20 帧相邻、3 帧分开、1 帧缺眉。行走第 18 帧出现反例，密集样本里的眉眼直接接触，成品却沿对角线分开。正装女士左侧两段均缺至少一笔，在 64 档下也没有眉眼共同占到的细列。保留未知，不能靠补肤色推断头发后面的结构。

**区分采到间隙和画出间隙。** 在确认丢失的 63 例中，有补偿的局部可见样本按每格 4、8、16、32、64 档，分别有 **4、42、58、63、63** 例能检出连续间隙。前两档对细缝很敏感。32 和 64 参与筛选。远行者行走第 5 帧就是反例，补偿后 32 档接触、64 档有间隙，不计入确认丢失。

对这 63 例只把局部票数增至每格 32 × 32，继续用[原选色器](../../src/pipeline/render/resolve.js)按原生格投票，47 例仍相邻、15 例仍共格、正装女士行走第 8 帧变为缺笔。未得到分开的两笔。保持相同的选色器，即使能采到肤色，逐格投票也不会主动为两笔之间的间隙留位置。该对照只针对这些部位，不能外推到其他采样任务。

### 只让出原有笔画占用的格子能做什么

[诊断夹具](../../tests/fixtures/feature-gap.js)只检查上限。允许让回的格里须有当帧 64 档的脸部可见样本，且没有两笔以外的精确原色贡献者。其他格锁定。固定这两个集合后，每笔各选一个不共用的原有格作为必须保留的点，检查这些点和全部锁定格是否还能分开。去掉其他可让格不会造成新接触。若连这个上限都无解，就无需枚举删格组合。上限允许让出多个格，不保证轮廓好看、间隙完整或相邻帧稳定。没有实际改写图集。

| 确认丢失的样本 | 同列有空一格的空间 | 只能避开四邻接 | 无法保住两笔并分开 |
| --- | ---: | ---: | ---: |
| 远行者待机 24 | 0 | 24 | 0 |
| 远行者行走 23 | 12 | 9 | 2 |
| 正装女士行走 16 | 0 | 1 | 15 |

- **远行者行走第 6 帧。** (75, 30) 是眉，(75, 31) 和 (75, 32) 是眼。中间格在 32 档有 807 个眼部、47 个肤色、170 个背景样本。让回这一格会去掉两处眼部胜出格中约 71% 的眼部样本。12 例同列机会里有 11 例只有一个同列组合，中间格均为眼，眼部样本 723–832 个，肤色只有 6–181 个。第 18 帧有两个同列组合，单列保留。
- **正装女士行走第 6 帧。** (70, 27) 同时是两笔唯一的贡献格。原 4 档有 6 票眉、1 票眼，两者共享图元和胜出颜色。32 档该格看到眉 311 个样本、眼 39 个。左下 (69, 28) 有眼 396 个、肤色 628 个，自动成品只选中肤色。删去共格会丢掉两笔。给已计入原色的眼继续加权也无法触发[现有补点](../../src/pipeline/render/layout.js)。
- **追加诊断。** 正装女士 16 例共格，按 4、32、64 档寻找眼部可见样本最多的格，分别只有 10、9、9 例在该位置有眼部原色贡献。远行者 23 例行走相邻在三档中均为 23 例。值得单独试验一次组内优先级，在共格时由作者指定哪一笔必须有独立表达。是否有合法位置、眼神是否稳定仍待验证。

### 验证与限制

无库夹具用两条同色条带，中间留 1/8 格间隙，再让第三物体挡住间隙。两次成品逐格相同，两个来源都被保留，诊断能区分间隙和遮挡。另有斜向留白、行边界、断列、共格与锁定格对照。两套工程的错误、警告和队列均空。真实角色的 96 帧 RGBA 与自动交付一致，重跑工程文件逐字节相同。浏览器核对 1,920 组角色、动作、帧、侧别、投影和采样密度组合，样本计数均吻合。

本机 Node 22.23.5 下，独立自动工程各需 1.13、1.07 秒。下方整段复验含两次预检、两套交付、局部重采与检查，单次约 11 秒，主进程峰值 RSS 约 243 MiB。当前夹具仅支持无贴图、固定镜头、没有重拟合事件的动作，密集投影只在局部执行。检查 108 项无库测试、29 项带库测试和默认构建。未改生产管线、库图或标注格式，未重烘整库。两名角色来自同一套素材，未验证其他美术风格、贴图、转头和真实眨眼。

## 复验

无库执行 `node --test tests/unit/feature-gap.test.js`。[有库](../init.md)在仓库根目录执行下面的命令。输出侧别 0 在画面右侧，1 在左侧。局部格号为 `128 * y + x`，样本计数依次为背景、眉、眼、指定脸部、其他。数据仅供试验使用，未向生产渲染提供角色名或测量结果。

```sh
node --input-type=module <<'JS'
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
import {makeScene} from './src/bake.js'
import {resolveInput} from './scripts/cli/sources.js'
import {captureGeometry} from './src/inputs/cache.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
import {detectPulses} from './src/pipeline/motion/recovery.js'
import {cacheRaster} from './src/pipeline/render/raster.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'
import {gapProbe} from './tests/fixtures/feature-gap.js'
const recipe={
 medium:[['2/1/1','2/2/0','2/0/0'],['2/1/2','2/2/1','2/0/0']],
 formal:[['0/1/0','0/1/1','0/0/0'],['0/1/2','0/1/3','0/0/0']]
}
const n=128,json=path=>JSON.parse(read(path))
async function probe(root,pairs) {
 const job=json(root+'/author/project.json'),{framing}=json(root+'/author/report.json')
 const pack=readActionSet(root+'/game'), out={}
 const pins=pairs.flatMap(([a,b,face])=>[a,b].map(detail=>({detail,over:[face],weight:1})))
 const details={sourceHash:framing.sourceHash,pins}
 for(const {id,clip} of job.actions){
  const {options}=await resolveInput({source:job.source,clip},process.cwd())
  const w=await makeScene({...options,frames:24,size:n,loop:true,framing,details})
  const c=captureGeometry(w,24),fit=fitRegions(c,w.camera,n),sample=gapProbe(c,n)
  assert.deepEqual(detectPulses(c,w.camera,n).detected,[])
  const raw=cacheRaster(c,null,w.camera,n,4),aligned=cacheRaster({...c,details},fit,w.camera,n,4)
  out[id]=pack.action(id).frames.map((frame,t)=>{
   const rows=pairs.map(()=>({}))
   for(const [pass,key] of [[raw,'raw'],[aligned,'fit']]){
    pass.project(t)
    pass.raster(true,obs=>{
     if(key==='fit'){
      const rgba=pack.pixels(frame)
      for(let q=0;q<n*n;q++)assert.equal(rgba.readUInt32LE(q*4),obs.sample.cover[q]>=.5?obs.sample.color[q]:0)
     }
     pairs.forEach((pair,j)=>{
       const maps={}
       rows[j][key]=sample(obs,pair,(d,labels)=>{if (key==='fit') maps[d]=labels})
       if(key==='fit')rows[j][key].maps=maps
     })
    })
   }
   return rows
  })
 }
 return out
}
const both=(e,s)=>[e.raw,e.fit].every(g=>[32,64].every(d=>g[d].state===s))
const loss=e=>both(e,'gap')&&['shared','touch'].includes(e.fit[4].reduced)
function summary(id,out){
 const count=(list,key)=>Object.fromEntries(Object.entries(Object.groupBy(list,key)).map(([k,v])=>[k,v.length]))
 for(const [clip,frames] of Object.entries(out))for(const side of [0,1]){
  const all=frames.map(f=>f[side])
  const lost=all.filter(loss)
  console.log(id,clip,side,'output',count(all,e=>e.fit[4].reduced),
    'gap',all.filter(e=>both(e,'gap')).length,'lost',lost.length,
    'dense',count(lost,e=>e.fit[32].reduced),'limit',count(lost,e=>e.fit.limit),
    'false split',all.filter(e=>both(e,'touch')&&e.fit[4].reduced==='apart').length)
  console.log('gap at 4/8/16/32/64',...[4,8,16,32,64].map(d=>lost.filter(e=>e.fit[d].state==='gap').length))
 }
}
function cells(g,d) {
 const [x,y,w]=g.rect,labels=g.maps[d]
 const rows=new Map()
 for(let i=0;i<labels.length;i++){
  const key=(y+Math.floor(i/(w*d*d)))*n+x+Math.floor(i/d)%w
  if(!rows.has(key))rows.set(key,[0,0,0,0,0])
  rows.get(key)[labels[i]]++
 }
 return rows
}
function explain(id,out){
 const cases=out.walk.map(f=>f[0]).filter(loss)
 const hit=(e,d)=>{
   const votes=cells(e.fit,d)
   const best=Math.max(...[...votes.values()].map(c=>c[2]))
   return best>0&&e.fit.bottom.some(q=>votes.get(q)[2]===best)
 }
 const vertical=cases.filter(e=>e.fit.limit==='vertical')
 console.log('walk',id,cases.length,'strongest eye retained at 4/32/64',...[4,32,64].map(d=>cases.filter(e=>hit(e,d)).length))
 const sixth=out.walk[5][0].fit
 console.log('frame 6',sixth.top,sixth.bottom,[...cells(sixth,32)].filter(([q,c])=>c[1]+c[2]>0))
 console.log('vertical options',vertical.map(({fit:g})=>{
  const v=cells(g,32)
  return g.bottom.filter(q=>g.top.includes(q-2*n)).map(q=>[q-n,g.bottom.includes(q-n),v.get(q-n)[2],v.get(q-n)[3]])
 }))
}
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync} from 'node:fs'
mkdirSync('assets/runs',{recursive:true})
const dir=mkdtempSync('assets/runs/strokes-')
console.log(dir)
for(const [id,pairs] of Object.entries(recipe)){
 const root=dir+'/'+id,job=json('jobs/native-size.json')
 if(id==='medium')job.source=json('jobs/walk.json').clips.find(c=>c.id===id).source
 job.actions.length=2
 const run=(...out)=>JSON.parse(execFileSync(process.execPath,
   ['scripts/cli/spriteloom.js','project','-',...out],{input:JSON.stringify(job)}))
 const view=run()
 assert.deepEqual(view.errors,[])
 job.pixelsPerUnit=90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
 const r=run(root)
 assert.deepEqual([r.errors,r.warnings,r.queue],[[],[],[]])
 const out=await probe(root,pairs)
 summary(id,out)
 explain(id,out)
}
JS
```
