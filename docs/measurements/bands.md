# 从可见样本找出分隔带

## 事先约定

基线 `02f5e84`。这轮判断在成品不再表达中间色时，能否发现并随动作重新找到两侧与中间的相对次序。最便宜的对照只存每格各来源覆盖数。保留现有成品，不直接改库或生产画法。

- 先用无库三维夹具，使两组的格内覆盖数和同色成品相同，一组中间色位于两笔之间，另一组把等量中间色放在外侧。手写期望。只给解析器可见样本，在整幅内扫描两轴，先提取再读成品。测同色、丢票、纯受光变化、大于一格的移动、闭合、遮挡、重现与错误续接。任一无法区分时停在局部取证。观察不等于有权限重绘。
- 固定规则后用正装女士 Punch_Right 第 12 帧复查已知位置。另用维修工和国王的 HitRecieve、Run_Left 验证新角色动作，均按 Idle 首姿高 90 px 锁定 128 格，24 帧。先看自动版原速。报告总候选、跨帧对应、未在原格贡献胜色的中间带、和更密采样的分歧。重拟合或成品不匹配时停止该段比较，不换样本。
- 仅在原生 4 × 4 采样内作发现。按已有三维表面回投验证相邻姿态。独立 16 × 16 对照只复查关系，不作输入。记录诊断耗时、内存和复核量。只有能区分相同覆盖、真实中断不延续、新角色中有可复验关系才保留共享只读入口。若误报或碎片过多，先保留不确定性，不能把全部检出项当作重绘任务。

### 复查口径

4 档按连续行或列读取互异的 A、C、B，C 横跨 1 到 4 个子样本。相邻扫描线的中间段相接或重叠且来源顺序相同才合并，分叉时拆开。单列也报告，至少两列才试相邻帧对应。中位扫描线上选 C 的中心及紧邻的两侧，各取一个三维样本。两帧互相投回，都可见且顺序与当帧来源相符，中点落在对方发现的窄带内才连。闭合、遮挡与新显露单独验证。

看过 4 档数量后、读取 16 档前固定复查办法。只在每段中位扫描线覆盖的细分范围验证。将这一列细分成四列，沿扫描方向在原中间段两侧各多查一像素。至少一列仍有 A、C、B 连续顺序，且中间的 C 和原中间段有位置重叠，计为局部复现。允许中间段精确宽度改变。另统计至少两列复现。单列命中只支持该位置存在某种关系，不能证明整段长度、语义归属或跨帧身份正确。复查沿用同一姿态与深度规则，独立读取局部样本，不调用 4 档提取器找答案。

## 裁决

**保留 [bands 只读查询](../ai-workflow.md#查看分隔带)，不给所有检出项自动补色。** 无需指定部件或答案坐标即可从整幅发现同色两笔之间被淘汰的来源。严格的样本对应可以跟随一部分移动的窄带。很细的带会反复出现或消失。同一角色每帧可有数百段，不能把它们直接交给人逐条审核。

[无库三维夹具](../../tests/unit/structure.test.js)中，两组同一格的四个采样位置分别为 `A A C B` 与 `C A A B`，A 和 B 同色。逐格来源份额、最终覆盖与颜色完全一致。前者检出 A、C、B，C 的 16 个样本均未贡献胜出色。后者检出 C、A、B。横向从第 1 列移动到第 5 列再回到第 2 列，受光变化没有打断跟随。纵向闭合、插入另一面、同标签但不同深度的面替换时均断开。另验行边界、透明空隙、分叉、过宽、循环接缝和单次末帧。

### 实际动作

按交付时长先看原位原速，两人留出均用未参与本次规则选择的动作。每个方向独立统计，重复的来源和同片区域在不同轴、不同帧会重复计数。表中“连边”按本段到下一帧的双向对应计一次。“两端复现”要求两端各自至少一细列复现。这验证局部次序，不足以证明跨帧身份。最后一列还要求中间段完全没有贡献胜色、局部复现且有前或后对应。

| 动作 | 全部段 | 至少两列 | 16 档复现 | 复现至少两细列 | 连边 | 两端复现 | 中间未贡献 | 有对应且未贡献并复现 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 正装女士出拳 | 1719 | 862 | 1602 | 1510 | 183 | 181 | 499 | 20 |
| 维修工受击 | 1916 | 787 | 1759 | 1655 | 164 | 158 | 917 | 56 |
| 维修工左跑 | 1894 | 1035 | 1747 | 1654 | 385 | 366 | 633 | 41 |
| 国王受击 | 6390 | 2892 | 5820 | 5464 | 954 | 931 | 2263 | 280 |
| 国王左跑 | 5049 | 2393 | 4646 | 4381 | 1004 | 973 | 1520 | 182 |
| 共 120 帧 | 16968 | 7969 | 15574 | 14664 | 2690 | 2609 | 5832 | 579 |

- 正装女士出拳第 12 帧，纵向的 `0/1/0 → 0/0/0 → 0/1/1` 位于 `[272,123,124]`、`[273,123,124]`，4 档两列均有分隔但肤色没有胜出。16 档复查中位列时四条细列均有此顺序。前后均无可靠对应，整段出拳该次序也没有形成纵向连边。此处若要求连续检出才允许表达，会把真正关心的笔画排除。
- 维修工左跑第 8–15 帧，纵向的 `2/0/0 → 2/1/1 → 2/4/0` 连续八帧中间段都没有胜色贡献，16 档各帧有三至四条细列复现。相反，第 16–20 帧另一个横向次序 `0/2/0 → 0/1/0 → 0/3/2` 虽有连续对应，五帧中位列的 16 档均未复现。跨帧稳定的粗采样也可能误导。
- 两名新角色 2,507 条对应中，2,428 条两端都能复现。共 15,249 段里有 1,277 段未复现。未测真实语义误报率，未给贴图、同一来源内部的折痕或一般多视角跟随下结论。

**下一裁决。** 在原始几何上选择两笔与允许重画的底色，按可见性和两笔的模型位置直接构造二维图案。与原来必须在目标格有本色样本的限制分开比较。保持原版可撤回，不能把闭合、遮挡或发梢损失当作获得间隙的代价。

## 复验

无库用 `node --test tests/unit/structure.test.js`。有库运行 `npm run -s loom -- trace jobs/bands.json` 或 `node --test tests/integration/trace.test.js`。单次独立 CLI 查询每 24 帧约 0.65–1.85 秒，峰值 RSS 约 132–147 MiB，JSON 约 252–893 KiB。下列复验在仓库根目录执行。生成自动工程，逐格比对原位 RGBA，再调用共享只读 CLI 并独立核对局部投影。所有像素一致，无警告和待决事件。全程不改工程输入。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
mkdirSync('assets/runs',{recursive:true})
const dir=mkdtempSync('assets/runs/bands-')
console.log(dir)
const read=p=>JSON.parse(readFileSync(p))
const cli=(cmd,job,...args)=>JSON.parse(execFileSync(process.execPath,
  ['scripts/cli/spriteloom.js',cmd,'-',...args],{input:JSON.stringify(job),maxBuffer:16777216}))
for(const name of ['womgl-formal','mengl-worker','mengl-king']){
  const job=read('jobs/native-size.json')
  job.source='library:'+name
  job.actions.length=2
  const view=cli('project',job)
  assert.deepEqual(view.errors,[])
  job.pixelsPerUnit=90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
  job.framing=cli('project',job).framing
  delete job.pixelsPerUnit
  job.actions=name==='womgl-formal'?[{id:'punch',clip:'Punch_Right',loop:false}]:
    [{id:'hit',clip:'HitRecieve',loop:false},{id:'run',clip:'Run_Left',loop:true}]
  const path=dir+'/'+name
  const r=cli('project',job,path)
  console.log(name,r.errors,r.warnings,r.queue,r.framing.sourceHash)
  assert.deepEqual([r.errors,r.warnings,r.queue],[[],[],[]])
}
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
import {cacheRaster} from './src/pipeline/render/raster.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'

function verify(tile,n){
  const cells=new Map()
  function at(x,y){
    if(x<0||y<0||x>=n*16||y>=n*16)return null
    const u=x>>4,v=y>>4,q=v*n+u
    if(!cells.has(q)){
      const g=tile(u,v,16)
      cells.set(q,Array.from(g.faces,(f,i)=>f?g.tags[i]:null))
    }
    return cells.get(q)[16*(y%16)+x%16]
  }
  return ({spans,axis,sources:[a,c,b]})=>{
    const [lane,start,end]=spans[Math.floor(spans.length/2)]
    let hits=0
    for(let l=4*lane;l<4*lane+4;l++){
      const read=i=>axis==='x'?at(i,l):at(l,i)
      for(let i=4*start-16;i<4*end;i++){
        if(read(i)!==a||read(i+1)!==c)continue
        let j=i+1
        while(j<4*end+16&&read(j)===c)j++
        if(i+1<4*end&&j>4*start&&j<4*end+16&&read(j)===b){
          hits++
          break
        }
      }
    }
    return hits
  }
}
for(const name of ['womgl-formal','mengl-worker','mengl-king']){
  const path=dir+'/'+name
  const {source,size:n,framing,actions}=read(path+'/author/project.json')
  const pack=readActionSet(path+'/game')
  for(const {id,clip,loop} of actions){
    const job={source,size:n,framing,clip,loop,space:'aligned',points:'bands'}
    const {traces,asset}=cli('trace',job)
    assert.equal(asset,framing.sourceHash)
    const {options}=await resolveInput({source,clip},process.cwd())
    const world=await makeScene({...options,size:n,frames:24,framing,loop,details:'scan'})
    const c=captureGeometry(world,24)
    const pass=cacheRaster(c,fitRegions(c,world.camera,n),world.camera,n,4)
    assert.equal(traces.length,24)
    for(const [t,{bands}] of traces.entries()){
      const rgba=pack.pixels(pack.action(id).frames[t])
      pass.project(t)
      pass.raster(true,({automatic:s,tile})=>{
        for(let q=0;q<n*n;q++)assert.equal(rgba.readUInt32LE(q*4),s.cover[q]>=.5?s.color[q]:0)
        const check=verify(tile,n)
        for(const [i,b] of bands.entries()){
          b.hits=check(b)
          if(!b.next)continue
          assert.ok(loop||t<23)
          const other=traces[(t+1)%24].bands[b.next-1]
          assert.equal(other.previous,i+1)
          assert.equal(other.axis,b.axis)
          assert.deepEqual(other.sources,b.sources)
          b.both=other
        }
      })
    }
    const rows=traces.flatMap(f=>f.bands)
    const count=fn=>rows.filter(fn).length
    console.log(name,id,rows.length,count(b=>b.spans.length>=2),
      count(b=>b.hits),count(b=>b.hits>=2),count(b=>b.next),
      count(b=>b.hits&&b.both?.hits),count(b=>!b.kept),
      count(b=>!b.kept&&b.hits&&(b.previous||b.next)))
    for(const b of rows)delete b.both
    writeFileSync(path+'/'+id+'.json',JSON.stringify(traces))
  }
}
JS
```
