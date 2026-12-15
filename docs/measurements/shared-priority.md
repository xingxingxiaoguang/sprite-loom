# 两笔共格时，能否优先表达其中一笔

2026-12-16 · 基线 `66ccbd3` · [成对来源诊断](feature-gap.md) · [执行规则](../../PLAN.md#执行规则)

## 先定问题

只裁决一次主次标注是否比单独给主笔加权更能保住动作中的辨识特征。先做研究对照。原工程、格式和生产逻辑不变。用[同一工程](../../jobs/native-size.json)的 Idle、Walk，128 格，首姿投影高 90 px，镜头与各段 24 帧原时钟不变。先查正装女士画面右侧，主笔眼 `0/1/1`，次笔眉 `0/1/0`，只允许脸部 `0/0/0` 让位。未经授权的鼻部、头发、轮廓外和已占格不动。先验合成的共格、独占、遮挡和空位反例，再看真实动作原速与第 6 帧。

- A 自动。B 只给主笔加权，沿用[首次跨素材实验](details.md)的 16 倍。两者独立走工程 CLI。
- C 指定组内优先级。仅在主笔有原色贡献且全部与次笔共格时，保留共用格，允许相邻、斜邻或其他原位的主笔候选参与一次投票。沿用相同的面积、跨度、色差、胜出来源授权和权重条件。以独立 8 × 8 可见样本计，候选须为全局主笔票数最多的格，且严格胜过每个共格的主笔票数。每帧至多新增一格。没有独立表达的必要或依据时沿用 B。只验一对来源。
- D 检查一种保守的时序限制。仅当 B 在两端都有独立主笔，且中间每帧 C 都有合法位置时才采纳整段新增结果。循环按原时钟接缝处理，两端不能是同一帧。单次动作不跨首尾。各格仍用当帧的选色，禁止在中间跳过真实遮挡。这样可以区分填补既有笔画的断续与另起一段新笔画。

检查独立主笔出现的连续性、可见主笔最集中处是否读得出来、相对脸部的跳动和新增单帧显隐。独立主笔指至少一格不与次笔共用，不要求中间再留一格。用独立的 32 × 32 可见样本复核落点，不参与选择。对比原尺寸原速，再看放大及逐帧。只保留有原速收益、未引入新的闪动或表情、遮挡、授权损伤的方案。不能只凭新增点数决定。优先更简单的 B，其次 C，只有 D 解决了 C 的实际问题才考虑加时序限制。记录完整等待与峰值内存。

若开发组通过，冻结后核对正装女士 Run 和 Wave，并用另一同色眉眼角色庄园领主 `womgl-medieval` 的 Idle、Walk、Run 和 Wave 检查复用。取景沿用各自双动作标定的锁，每人只标记一次。若新动作超过原锁或无法复现实际基线，单列限制。没有触发就不算有收益。任一方案若只增加点数、出现闪动或误伤，停止推广该方案。暂无把研究入口接入生产的计划。

## 开发组与冻结

正装女士待机四版一致。行走第 6 帧 A、B 主要读到靠近发缘的一个深点。C 将脸部内侧 (69, 28) 补回，保留 (70, 27)，第 7 帧 B 已能补眼，C 在第 8 帧又补回同一侧的点。原速看，B 中单独冒出又缩回的一笔在 C 中连上了前后动作。斜向深色仍可能读作一笔。第 19–21 帧眉部的显隐未变。

行走独立眼点 A 12 帧、B 17 帧、C 24 帧。C 比 B 多出的第 1–6 和 8 帧都命中独立 32 档眼部最强格。D 与 C 完全一样。循环首尾一起计，B 的独立眼点显隐切换 4 次，C 为 0 次。用每帧 32 档可见眼部重心之差四舍五入到整格，把前后帧眉眼格集合平移到当前帧。若同一格前后都有而当前无，或前后都无而当前有，记录一次供复核。B 有 5 处，C 保留其中 3 处、未新增。遮挡至无样本或单次动作没有两邻帧时跳过。位置与数目变化可以是真实运动，不能代替看图。

冻结 C，与 A、B 对比。D 在开发组没有独立收益，不据留出结果改选。规则见[研究夹具](../../tests/fixtures/shared-priority.js)。留出按上文取样。庄园领主按原有[眼部标注](part-transfer.md)的 A 眼 `2/2/1` 及相应眉 `2/2/0`，仅允许脸部 `2/0/0`，先核对待机首姿几何。留出中如有新增单帧闪动，保留反例，停止推广。

## 跨动作裁决

**C 不推广。** 组内优先级对正装女士的行走、挥手有效。逐帧选择在跑步中引入新闪动。D 保留作下一轮待验的研究候选。两人现有样本都已开放，不能把 D 在这组数据上的结果当作另一次独立验证。现有 CLI、自动图、标注和默认成本保持原样。

表中为画面右侧指定的眼睛独占至少一格的帧数。每段 24 帧。同一眼有一格独占、另一格与眉共用也算有独立位置。它仍可能在视觉上与眉、头发相连。最后一列按 B、C、D 顺序，数独立眼点在有和无之间切换的次数。

| 角色与动作 | A 自动 | B 只加权 | C 逐帧优先 | D 只补连续缺口 | 显隐切换 B / C / D |
| --- | ---: | ---: | ---: | ---: | ---: |
| 正装女士待机 | 24 | 24 | 24 | 24 | 0 / 0 / 0 |
| 正装女士行走 | 12 | 17 | 24 | 24 | 4 / 0 / 0 |
| 正装女士跑步 | 4 | 4 | 14 | 4 | 8 / 12 / 8 |
| 正装女士挥手 | 11 | 12 | 23 | 23 | 4 / 2 / 2 |
| 庄园领主待机 | 24 | 24 | 24 | 24 | 0 / 0 / 0 |
| 庄园领主行走 | 0 | 5 | 14 | 6 | 4 / 4 / 2 |
| 庄园领主跑步 | 7 | 14 | 14 | 14 | 8 / 8 / 8 |
| 庄园领主挥手 | 14 | 14 | 15 | 15 | 4 / 2 / 2 |
| 合计 | 96 | 114 | 152 | 134 | 32 / 28 / 22 |

- **不能让总数掩盖闪动。** 正装女士跑步第 8 帧，(71, 26) 以 19 张可见眼部票胜过共格 (72, 26) 的 18 票。加密复核为 289 对 291，次序反过来。第 9 帧原 8 档为 19 对 21，眼部重心仅移约 0.025 格，C 的横笔却缩了一格。两帧 B 的这个部位没有变化。第 14、24 帧还各出现一个相对 B 新增的单帧空缺，分别位于 (72, 30) 与 (70, 28)。重心对齐检查只作提示。第 8 帧的变化也说明仅数这种空缺或孤点会漏掉笔画变宽。
- **部分连续动作确有收益。** 正装女士挥手第 8–18 帧都能看到稳定的眼部落点，C、D 接上 B 已有的第 7、19 帧。第 6 帧票不足，仍保留共格。庄园领主行走时 C 比 B 多 9 帧，但第 5 帧还有单帧缺口。D 只补入跨循环的第 1 帧，放弃另两段。领主跑步没有新增结果，不能计作跨角色收益。
- **保留异常。** 庄园领主待机首姿眉的投影横宽约 1.75 格，眼高 1.37 格，位置符合预设配对。领主挥手 A 和 B 都有 `unsupported` 运动补偿警告。仅用初始拟合重放时，第 3 帧就与工程不符。依照[恢复逻辑](../../src/pipeline/motion/recovery.js)保留第 1 帧原拟合，其余帧用排除该帧后的重拟合，并以原首姿对齐，才与交付逐格相符。该段不作为无警告验收。
- **一帧的承接证据仍须独立成立。** 新增位置只使用当帧可见样本，实际落笔的原色贡献者全部是允许让位的脸部。8 档选格，32 档独立复核是否有一处独占眼点落在可见眼部样本数最多的格，并列时有一处命中即可。A、B、C、D 分别为 94、112、148、132 帧。C 在正装女士跑步补出的 10 帧中有 2 帧未命中。未改变原有眉眼格、轮廓、遮罩、时钟或其他颜色。

### 时序约束能保证什么

D 把 B 已有独立眼点的帧当作两端，只接通中间每帧都获得合法候选的缺口。对一段连续的 `1 0 … 0 1`，把中间的 0 全部改为 1，恰好消掉两次显隐切换。各段互不重叠。原循环跨尾首时同样适用。单次动作缺头、缺尾不补。**这个保证仅限是否独占一格。** 位置、颜色、长度和真实表情变化仍须另验。两端独立也不能给中间的遮挡帧授权。

D 比 B 多 20 帧，共接通 5 段，独立眼点切换从 32 减到 22。按可见重心对齐的单帧变化提示从 21 处降到 17 处，未见新增位置。C 为 18 处，其中有两处新增。D 没有改善两人的跑步。仅凭这一批结果还不能推广。要改变这个决定，需要用未打开的动作验证 D 是否既有实际触发，又能保住真实显隐和眼神。

### 范围与成本

- [无库夹具](../../tests/unit/shared-priority.test.js)检查相同图元下同色两笔、原有独占、票数相同、授权、局部与完整遮挡、首尾接缝及无中间依据。另穷举长度 1–8 的三类帧状态，含循环与单次共 19,680 种组合，核对每段只消掉两次切换。
- 两人都来自同一素材系列。只测一对源块、固定视角、无贴图，未评估真实眨眼、完整转身、多组标注冲突、人工偏好或制作工时。实验使用原始样本重新收集候选，在副本中把已占格排除出竞争，保留它的所有可见票和原色。生产实现未引入第二次收集或新字段。
- Node 22.23.5 本机一次复验约 19.12 秒，主进程峰值 RSS 约 267 MiB。含 8 次 CLI 交付、研究复放与多档核对。只重放已烘焙的两人八段约 7.95 秒，含高密度复核。复验产生的工程和记录逐字节匹配。每帧 A、B 都通过独立图集读回，C 只在记录格允许变化，D 逐帧选用 B 或 C。浏览器读回四版共 768 帧次无像素差异。通过 111 项无库、29 项带库、默认构建、175 组规格与形变、48 组起点、148 条目各抽一段。未整库重烘。

## 复验

无库运行 `node --test tests/unit/shared-priority.test.js`。[初始化库](../init.md)后在仓库根目录执行下方命令，输出到新目录。默认重跑本次两人八段，后续的[六段独立复验](shared-transfer.md)只换输入动作。每行依次列出动作、版本、独立帧数、32 档最强格命中帧数、显隐切换次数、单帧提示数、相对 B 新增的提示。提示中依次为从 1 开始的帧号、格号 `128*y+x` 和当前是否占格。旁存的 JSON 含眼眉位置、8 档与 32 档眼部样本数和 B、C、D 相对于 A 的逐帧改色。实验不替代工程的复核和改稿。

```sh
node --input-type=module <<'JS'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
mkdirSync('assets/runs',{recursive:true})
const read=f=>JSON.parse(readFileSync(f)),dir=mkdtempSync('assets/runs/priority-')
const fresh=process.env.LOOM_GAP_TRANSFER==='1'
console.log(dir)
const specs={formal:['womgl-formal','0/1/1','0/1/0','0/0/0'],lord:['womgl-medieval','2/2/1','2/2/0','2/0/0']}
function bake(name,transfer=false){
 const [source,detail,secondary,face]=specs[name],job=read('jobs/native-size.json')
 job.source='library:'+source
 job.actions.length=2
 const path=dir+'/'+name+(transfer?(fresh?'-check':'-more'):'')
 const run=(...out)=>JSON.parse(execFileSync(process.execPath,['scripts/cli/spriteloom.js','project','-',...out],{input:JSON.stringify(job)}))
 if(transfer){
  delete job.pixelsPerUnit
  job.framing=read(dir+'/'+name+'/author/report.json').framing
  job.actions=fresh
    ? ['Punch_Right','Kick_Left','Interact'].map((clip,i)=>({id:['punch','kick','interact'][i],clip,loop:false}))
    : [{id:'run',clip:'Run',loop:true},{id:'wave',clip:'Wave',loop:false}]
 }else{
  const view=run()
  assert.deepEqual(view.errors,[])
  job.pixelsPerUnit=90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
 }
 const r=run(path)
 console.log(name,transfer,r.warnings)
 assert.deepEqual([r.errors,r.queue],[[],[]])
 const pin={detail,over:[face],weight:16}
 const details={sourceHash:r.framing.sourceHash,pins:[pin]}
 job.details=details
 const b=run(path+'-weight')
 assert.deepEqual([b.errors,b.queue],[[],[]])
 assert.deepEqual(r.warnings,b.warnings)
 assert.deepEqual(r.framing,b.framing)
 return {path,pin,secondary}
}
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
import {detectPulses,decisionScope} from './src/pipeline/motion/recovery.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
import {cacheRaster} from './src/pipeline/render/raster.js'
import {primitiveMap} from './src/pipeline/render/resolve.js'
import {paint} from './src/pipeline/render/output.js'
import {gapProbe} from './tests/fixtures/feature-gap.js'
import {pairTrial,bridgeChoices} from './tests/fixtures/shared-priority.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'
const n=128
function checkPose(obs,probe,pair,result,base){
 let votes,center,fine
 const {rect:[x,y,w]}=probe(obs,pair,(d,labels)=>{if(d===32) votes=labels; if(d===8) fine=labels})
 const cells={},stride=32*w
 let dx=0,dy=0,total=0
 for(let i=0;i<votes.length;i++)if(votes[i]===2){
  const u=x+(i%stride+.5)/32,v=y+(Math.floor(i/stride)+.5)/32
  const q=Math.floor(v)*n+Math.floor(u)
  cells[q]=(cells[q]??0)+1
  dx+=u;dy+=v;total++
 }
 if(total)center=[dx/total,dy/total]
 const taps={}
 for(let i=0;i<fine.length;i++)if(fine[i]===2){
   const key=(y+Math.floor(i/(64*w)))*n+x+Math.floor(i/8)%w
   taps[key]=(taps[key]??0)+1
 }
 const {first,second,independent,weighted,priority,reason}=result
 const pixels=paint(priority.color,Uint8Array.from(obs.automatic.cover,v=>v>=.5),n,false)
 const expected=Buffer.from(base)
 for(const e of priority.details.edits){
  const q=e.y*n+e.x
  assert.equal(expected[4*q+3],255)
  assert.equal('#'+expected.toString('hex',q*4,q*4+3),e.before)
  expected.write(e.after.slice(1),q*4,'hex')
  if(reason!=='added')continue
  assert.ok(first.length&&first.every(p=>second.includes(p)))
  assert.ok(!first.includes(q)&&!second.includes(q))
  const tile=obs.tile(e.x,e.y,8)
  let hits=0
  for(let i=0;i<64;i++)if(tile.faces[i]&&tile.tags[i]===pair[1])hits++
  assert.equal(hits,e.hits)
  assert.equal(hits,Math.max(...Object.values(taps)))
  assert.ok(first.every(q=>(taps[q]??0)<hits))
  const g=obs.tile(e.x,e.y,4)
  const refs=new Set()
  for(let i=0;i<16;i++)if(g.faces[i]&&g.rgba[i]===obs.automatic.color[q])refs.add(g.tags[i])
  assert.deepEqual([...refs],[pair[2]])
 }
 assert.ok(expected.equals(Buffer.from(pixels.buffer)))
 return {first,second,independent,reason,center,cells,taps,b:weighted.details.edits[0],c:priority.details.edits[0]}
}
async function runTrial({path,pin,secondary}){
 const job=read(path+'/author/project.json')
 const {framing}=read(path+'/author/report.json')
 const report=read(path+'-weight/author/report.json')
 const base=readActionSet(path+'/game'),weighted=readActionSet(path+'-weight/game')
 assert.deepEqual(base.manifest,weighted.manifest)
 const out={}
 for(const {id,clip,loop} of job.actions){
  const {options}=await resolveInput({source:job.source,clip},process.cwd())
  const world=await makeScene({...options,frames:24,size:n,loop,framing,details:'scan'})
  const cache=captureGeometry(world,24)
  const {detected}=detectPulses(cache,world.camera,n)
  const passes=c=>{
   const fit=fitRegions(c,world.camera,n,cache.positions[0])
   return [4,8].map(d=>cacheRaster(c,fit,world.camera,n,d))
  }
  const original=passes(cache),good=[]
  let clean
  if(detected.length){
   console.log('refit',path,id,detected)
   assert.equal(decisionScope(detected.length,24),'segment')
   assert.ok(report.warnings.some(w=>w.id===id&&w.reason==='unsupported'))
   for(let t=0;t<24;t++)if(!detected.includes(t))good.push(t)
   clean=passes({...cache,positions:good.map(i=>cache.positions[i]),normals:good.map(i=>cache.normals[i])})
  }
  const pair=pairTrial(n,primitiveMap(cache).primitive,pin,secondary)
  const probe=gapProbe(cache,n),pairKeys=[secondary,pin.detail,...pin.over]
  const details=report.details.find(d=>d.id===id)
  const frames=[]
  for(const [t,f] of base.action(id).frames.entries()){
   const j=good.indexOf(t),[raw,dense]=j<0?original:clean
   raw.project(j<0?t:j);dense.project(j<0?t:j)
   raw.raster(true,obs=>dense.raster(true,({grid})=>{
    const mask=Uint8Array.from(obs.automatic.cover,v=>v>=.5)
    const check=(p,c)=>assert.ok(p.pixels(f).equals(Buffer.from(paint(c,mask,n,false).buffer)),id+' '+(t+1))
    check(base,obs.automatic.color)
    const result=pair(obs,grid)
    check(weighted,result.weighted.color)
    assert.deepEqual(result.weighted.details.status,details.status[t])
    assert.deepEqual(result.weighted.details.edits,details.edits[t])
    frames.push(checkPose(obs,probe,pairKeys,result,base.pixels(f)))
   }))
  }
  const keep=bridgeChoices(frames,loop)
  frames.forEach((e,t)=>e.d=keep[t]?e.c:e.b)
  out[id]=frames
 }
 return out
}
function score(frames,k,loop){
 const ids=f=>[...f.first,...(f[k]?[n*f[k].y+f[k].x]:[])]
 const primary=f=>ids(f).filter(q=>!f.second.includes(q))
 const independent=frames.map(f=>primary(f).length>0)
 const max=f=>Math.max(0,...Object.values(f.cells))
 const hits=f=>primary(f).some(q=>max(f)>0&&f.cells[q]===max(f))
 const flips=[],flash=[]
 for(const [t,e]of frames.entries()){
  const a=(t+frames.length-1)%frames.length,b=(t+1)%frames.length
  if((loop||t>0)&&independent[t]!==independent[a])flips.push(t+1)
  if(!loop&&(a>t||b<t))continue
  const part=f=>new Set([...ids(f),...f.second])
  if(!e.center||!frames[a].center||!frames[b].center)continue
  const shift=f=>new Set([...part(f)].map(q=>q+Math.round(e.center[0]-f.center[0])+n*Math.round(e.center[1]-f.center[1])))
  const left=shift(frames[a]),here=part(e),right=shift(frames[b])
  for(const q of new Set([...left,...here,...right]))
    if(left.has(q)===right.has(q)&&left.has(q)!==here.has(q))flash.push([t+1,q,Number(here.has(q))].join('/'))
 }
 return {independent:independent.filter(Boolean).length,peak:frames.filter(hits).length,flips,flash}
}
for(const id of ['formal','lord'])for(const more of [false,true]){
 const options=bake(id,more)
 if(fresh&&!more)continue
 const out=await runTrial(options)
 writeFileSync(options.path+'.json',JSON.stringify(out))
 for(const [clip,frames]of Object.entries(out)){
  const loop=clip!=='wave'&&!fresh
  const b=score(frames,'b',loop)
  for(const k of 'abcd'){
   const s=score(frames,k,loop)
   console.log(clip,k,s.independent,s.peak,s.flips.length,s.flash.length,s.flash.filter(h=>!b.flash.includes(h)))
  }
  console.log('C',frames.flatMap((e,t)=>e.c&&!e.b?[t+1]:[]),'D',frames.flatMap((e,t)=>e.d&&!e.b?[t+1]:[]))
 }
}
JS
```
