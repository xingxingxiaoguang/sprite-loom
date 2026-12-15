# 表面之间的明暗关系

## 事先约定

基线 `9b9efbc`。在[六段复验](shared-transfer.md)的自动版上，判断能否从整个人物中找出随动作消失又恢复的明暗边界，并把选色损伤和原有关系、转光、遮挡分开。最便宜的对照是保留原色，原速播放后逐帧复查。只读取证，不加生产参数。

- 开发用正装女士 Punch_Right，先看 128 格原位原速，再核对第 12 帧 (68, 31) 四邻。按待机首姿高 90 px 锁定。固定判据后再量同人 Kick_Left、Interact 与庄园领主三段。这六段曾用于位置研究，复验只针对新判据。
- 全身用横竖相邻格，透明边界只看轮廓。保留实际胜出的来源，对照固有色和受光后的成品。把 Oklab 明度差绝对值至少 0.10，受光后减半或反向的边列为核对线索，同时看色度。该值只用于排序筛选，不代表人眼阈值。
- 跨帧跟踪边两侧胜出色的三维贡献点，连续三姿都可见、相邻且原来源仍胜出。两点各自受光颜色恒定，成品首尾相同，中间明度差减半或反向才记为候选。真实转光、轮廓进出、两点同格、遮挡、来源更替单列或排除。复查最强实例的高密采样。不能牺牲头发尖端、表情、手臂遮挡和真实高光。
- 逐帧对照 CLI 交付像素。记录复验耗时和样本规模，诊断不进生产。多角色复现同类可分损伤且有保护条件才考虑约束，否则停下该种修正，记录反例并回到 P4 重判。计数不决定审美。

### 开发段补充的反证

正装女士出拳首轮有 215 对候选，其中 208 对落在同一连通块内。逐点比较可能高估损伤。保留原筛选结果，在查看其他五段前增加两项反证。

1. 让两格一起在中帧平移至多一格（含对角），保持方向、两侧来源与准确颜色。若找到同样的边，注明邻域仍有这种关系，不能单凭原位消失就修。相同颜色也可能来自另一折面，这只是一项保守排除。
2. 三姿六格均按 32 × 32 重新验深、选图元和颜色。先问是否仍同自动版。专门统计两端和自动版一致、中帧恢复原关系的案例。检查两侧 32 档中原来源、原色的票数。若高密下仍有变化，不能把问题简单归于样本数。若密度改变了来源，不把碰巧同色算作恢复。

六段结果出来后另做探索性核对，不改变原判据。对邻格没有同一关系且高密恢复的中帧，按动作、帧、坐标去重，单独把这一格改回高密色，仍用同一判据检查四邻。另按相同两侧来源、相接的格边合并静态减弱和反转，找出整段关系供原速复查。这两项用过全部样本，不作为独立验收。

## 裁决

**保留跨帧取证，停止逐格恢复明暗。下一轮检查成段的材质边界。** 两个表面点受光不变，只能说明这两个点值得跟。它们投到的两个像素，还同时承担别的边、亮斑或轮廓。两人均能复现这种冲突。即使增采支持回填，也没有足够的保护条件自动改色。

这一轮把“视觉锚点”作为可检验的工作假设。每个例子先指明要读出的关系，例如手臂在躯干前，衣料有上下两层，眉与眼之间有间隔。观察单位有三种。

| 要读出的关系 | 取自模型与动画的证据 | 可以否决修正的反例 |
| --- | --- | --- |
| 外轮廓及前后次序 | 覆盖、深度、三维点的逐姿态可见性 | 手臂遮脸时眼睛本应消失。透明色不参与明度差计算。 |
| 两块颜色能否分开 | 每侧实际贡献颜色的源块、固有色、表面法线与受光档、成品亮暗次序及色度距离 | 原本同色，或受光虽压低明度差但两侧色度仍不同。 |
| 一段边跟着动作是否仍在 | 动画驱动的三角面回投、两点邻接、附近是否还有同来源同配色的边 | 位置挪动、显隐、受光变化。一处恢复又会破坏相邻关系。 |

[Bénard 等的风格化动画时序综述](https://www-sop.inria.fr/reves/Basilic/2011/BBT11/paper.pdf)讨论了风格、跟随运动与减少闪动和滑动之间的取舍。[Rusinkiewicz 等的局部明暗研究](https://pixl.cs.princeton.edu/pubs/rusinkiewicz_2006_esf/index.php)通过调整局部有效光向增强形状细节。本轮只借用区分表面运动与图像关系、检查局部形状表达的思路。未实现该光照算法，也没有把筛选规则当成人类视觉模型。

## 两类容易混淆的损伤

所有坐标以 128 格画幅左上角为零，帧号从 1 开始。先从自动版看全身原速，局部放大用于核对。固定成品选中的图元和透明度，用原材质色作诊断对照。两人均为无纹理平色材质，逐一断言原色等于色阶第 2 档（档位从 0 开始）。按 [Oklab](https://www.w3.org/TR/css-color-4/#ok-lab) 计算第二格减第一格的明度差 ΔL。另量 a、b 平面的欧氏距离。两者均无单位。

### 眼点已经胜出，局部缺少分隔

正装女士 Punch_Right 第 12 帧。中心眼点 (68, 31) 来自 `0/1/1`，原色与成品都为 `#31251c`。它和下列四格的贡献点全在第 2 档。32 × 32 重算后五格成品色都不变。

| 相对位置 | 4 × 4 胜出色的最近贡献源 | 成品 | 相对眼点 ΔL | 色度距离 |
| --- | --- | --- | ---: | ---: |
| 上方眉毛 | `0/1/0` | `#31251c` | 0.000 | 0.000 |
| 右侧头发 | `0/2/1` | `#68220c` | +0.081 | 0.083 |
| 左侧与下方脸颊 | `0/0/0` | `#cead86` | +0.492 | 0.042 |

中心有 839 个眼部样本和 185 个肤色样本。上格情况更复杂，眉 313、眼 109、头发 354、皮肤 248。眉和眼属于同一图元，先合计赢下图元，最终选出相同的深棕。上格有多种贡献，不能称为纯眉格。这里已经存在很强的眼肤对比。继续压暗眼点无法从输入推断出缺少的留白。结合[眉眼间隙](feature-gap.md)，保留给部件表达层决定是否需要拆开这两笔。

### 较长的边在受光后变弱

每对相邻格只计一次。把固有色明度差至少 0.10 的边分成三种，反转优先，其余按明度差绝对值减半和保留区分。同一对主要来源的减弱或反转格边共享端点时连成一组，长度计单位格边数。仅角相接也能入组，不能据此断言是同一条三维曲线。下表最后两列是探索性读数。

| 角色与动作 | 透明边界 | 固有色强边 | 减半 | 反转 | 最长组 | 首个最长帧 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 正装女士出拳 | 9,802 | 2,877 | 150 | 43 | 18 | 1 |
| 正装女士踢腿 | 9,496 | 3,384 | 53 | 18 | 6 | 4 |
| 正装女士交互 | 7,600 | 3,967 | 61 | 31 | 5 | 7 |
| 庄园领主出拳 | 9,796 | 4,153 | 325 | 162 | 16 | 2 |
| 庄园领主踢腿 | 9,096 | 3,603 | 323 | 86 | 10 | 6 |
| 庄园领主交互 | 7,350 | 3,707 | 130 | 55 | 6 | 1 |

- **前臂与绿裙**。正装女士出拳第 1 帧，(66, 40) 到 (66, 41)，前臂在前。皮肤 `#cead86` 进入暗面，绿裙 `#466843` 进入亮面。ΔL 从 −0.287 变成 −0.090，色度距离从 0.079 变成 0.078。同组有 18 条格边，局部明暗反向。彩色画面仍能靠肤色和绿色区分两侧。
- **上衣接缝**。庄园领主出拳第 2 帧，(57, 47) 到 (57, 48)，棕色衣料 `0/3/0` 与 `0/1/1` 之间的 ΔL 从 −0.104 变成 −0.029，色度距离从 0.021 变成 0.009。16 条格边有 15 条压缩到这组差值，另 1 条反转。这对来源在出拳 24 帧中每帧都有减弱或反转的边，不能靠查一帧的闪动发现。没有证明每一帧对应的都是同一段三维边界。

## 跨帧复核

[只读夹具](../../tests/fixtures/structure.js)在每个可能的起始帧，从成品明度差至少 0.10 的有色相邻格出发，包括同材质内部的受光分界。复用 [traceSurface](../../src/pipeline/render/trace.js) 的 `aligned`、`color` 回投，取实际贡献胜出色的最近样本。记录两侧来源顺序，不按屏幕坐标重新排序。三帧用同一三角面的重心坐标，逐姿态核对深度。第二目标只作首尾对照，单次动作不接首尾。

40,403 个三帧起点中，7,899 对可见性不成立或不确定，9,219 对分离或落在同格，4,560 对原来源不再贡献胜色，2,774 对真实点色有变，2,843 对成品首尾不同，12,417 对保留。按程序首个排除原因计。余下 664 对明度差减半、27 对反向。允许胜色有多个实际来源，691 对中有 47 对至少一格存在这种歧义。同一格可参与多对，不能等同于 691 次可见闪烁。

| 角色与动作 | 起点 | 候选 | 两点同源块 | 附近仍有 | 高密同成品 | 高密恢复 | 恢复且附近无 | 涉及格 | 波及别边的格 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 正装女士出拳 | 7,992 | 215 | 208 | 184 | 148 | 28 | 7 | 5 | 3 |
| 正装女士踢腿 | 8,571 | 249 | 247 | 222 | 190 | 20 | 0 | 0 | 0 |
| 正装女士交互 | 7,536 | 69 | 68 | 57 | 34 | 13 | 2 | 2 | 2 |
| 庄园领主出拳 | 5,816 | 67 | 57 | 47 | 29 | 16 | 5 | 5 | 3 |
| 庄园领主踢腿 | 5,349 | 71 | 65 | 52 | 55 | 7 | 2 | 2 | 1 |
| 庄园领主交互 | 5,139 | 20 | 13 | 13 | 8 | 8 | 5 | 5 | 3 |
| 合计 | 40,403 | 691 | 658 | 575 | 464 | 92 | 21 | 19 | 12 |

附近检查与高密检查相互独立。高密同成品要求六格颜色都一致且各自原来源仍贡献。高密恢复要求两端一致、中间两格恢复到各自稳定点色且原来源仍贡献。其余 135 对归入其他变化。高密只提供另一种采样密度下的对照。最后两列对 21 对去重后逐格检查，未同时改多格。

1. **相邻位置有同一配色**。正装女士出拳第 16–18 帧，脸上两点按先后投到 (72, 32)、(72, 31)、(71, 31) 和各自下方。两点颜色始终是 `#9f8566` 和 `#cead86`。成品 ΔL 为 +0.134、−0.291、+0.134。第 17 帧左下一格仍有同向同源同色对。32 档复算也保留反转。只看两个投影格会漏掉邻域里的边。
2. **一格牵连三条边**。同动作第 10–12 帧，(70, 105) 中间变成 `#f3cc9f`，与上下两格同色。该帧按 32 档重算，原肤色 `#cead86` 以 572 对 452 胜出。单独采纳它，恢复上下明暗差的同时与左侧 (69, 105) 同色，左边明度差从 0.101 降到 0。没有证据表明哪一笔对表演更重要。

## 下一裁决

从庄园领主衣料接缝和正装女士前臂开始，检查能否让**连续一段边两侧的色块随动作可辨**。用现有 [innerEdges](../../src/pipeline/render/inner.js) 作廉价对照，先量深度断层和法线折角能解释多少。与同一格边序列上的来源、色度和明暗关系对读。真实遮挡即中断，不要求每个像素不变。若现有内线已能保护可读性便沿用。如果跨角色、跨新动作仍有连续损伤且能保护高光、薄结构、其他邻边与表演，才试只在连贯边段上约束受光档。不能安全区分时保留只读复核。

## 复验

无库运行 `node --test tests/unit/structure.test.js`，覆盖明度次序、色度、可见性、移动、邻接、同色异源、边的连接与四邻误伤，并用已知双色平面检查成品、回投和高密投票。带库在仓库根目录执行下列命令。两人的 SHA-256 分别以 `2b608986111d` 和 `80b213509925` 开头，完整值和取景随命令输出。四邻的坐标从中心按上、右、下、左展开。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs'
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'
import {boundaries,collateral,contrast,studyStructure} from './tests/fixtures/structure.js'

mkdirSync('assets/runs',{recursive:true})
const dir=mkdtempSync('assets/runs/structure-')
console.log(dir)
for(const name of ['womgl-formal','womgl-medieval']){
  const job=JSON.parse(readFileSync('jobs/native-size.json'))
  job.source='library:'+name
  job.actions.length=2
  const run=(...out)=>JSON.parse(execFileSync(process.execPath,
    ['scripts/cli/spriteloom.js','project','-',...out],{input:JSON.stringify(job)}))
  const view=run()
  assert.deepEqual(view.errors,[])
  job.pixelsPerUnit=90*view.pixelsPerUnit/view.views[0].projected[0].first[1]
  job.framing=run().framing
  delete job.pixelsPerUnit
  job.actions=['Punch_Right','Kick_Left','Interact'].map((clip,i)=>({
    id:['punch','kick','interact'][i],clip,loop:false
  }))
  const path=dir+'/'+name,r=run(path)
  assert.deepEqual([r.errors,r.warnings,r.queue],[[],[],[]])
  const pack=readActionSet(path+'/game'),n=job.size
  console.log(name,r.framing)
  for(const {id,clip,loop} of job.actions){
    const {options}=await resolveInput({source:job.source,clip},process.cwd())
    const world=await makeScene({...options,frames:24,size:n,loop,framing:r.framing,details:'scan'})
    const tag=world.surfaceRef
    world.surfaceRef=(o,m)=>({...tag(o,m),base:'#'+m.color.getHexString()})
    const {frames,counts,candidates,details,probe}=studyStructure(captureGeometry(world,24),world.camera,pack,id)
    const groups=frames.map(f=>boundaries(f,n))
    const t=groups.reduce((best,g,t)=>(g[0]?.length??0)>(groups[best][0]?.length??0)?t:best,0)
    const top=groups[t][0],a=frames[t].cells[top[0].q],b=frames[t].cells[top[0].k]
    const pairs=frames.flatMap(f=>f.pairs)
    const unique=new Map()
    let isolated=0
    for(const [i,{shift,result}] of details.entries()){
      if(shift||result!=='restored')continue
      isolated++
      for(const p of candidates[i][1]){
        if(p.color===p.pointColor)continue
        const key=p.frame+'/'+p.q
        if(unique.has(key))assert.equal(unique.get(key).after,p.pointColor)
        unique.set(key,{after:p.pointColor,risk:collateral(frames[p.frame-1].cells,n,p.q,p.pointColor)})
      }
    }
    console.log(id,counts,{
      outline:frames.reduce((s,f)=>s+f.outline,0),
      strong:pairs.filter(e=>Math.abs(e.base.light)>=.10).length,
      weakened:pairs.filter(e=>e.loss==='weakened').length,
      reversed:pairs.filter(e=>e.loss==='reversed').length,
      longest:[t+1,top.length,a.x,a.y,a.tag,b.tag,top[0].base,top[0].lit],
      trials:Object.values(counts).reduce((s,c)=>s+c,0),events:candidates.length,
      within:candidates.filter(([[a,b]])=>a.origin===b.origin).length,
      nearby:details.filter(d=>d.shift).length,
      same:details.filter(d=>d.result==='same').length,
      restored:details.filter(d=>d.result==='restored').length,
      isolated,cells:unique.size,risk:[...unique.values()].filter(c=>c.risk.length).length
    })
    if(id==='punch'&&name==='womgl-formal'){
      const q=31*n+68,qs=[q,q-n,q+1,q+n,q-1]
      console.log(qs.map(i=>frames[11].cells[i]),probe(12,qs))
      for(const [i,e] of candidates.entries()){
        const [a,b]=e[1]
        if(![[17,72,31],[11,70,104]].some(([t,x,y])=>a.frame===t&&a.x===x&&a.y===y&&b.q===a.q+n))continue
        console.dir([e.map(([p,r])=>[p.frame,p.x,p.y,r.x,r.y,contrast(p.color,r.color)]),details[i]],{depth:6})
      }
    }
  }
}
JS
```

本机一次从标定到 CLI 交付和取证约 12.68 秒，进程峰值 RSS 约 343 MiB，含诊断缓存，不含浏览器。144 帧与独立读回的图集逐像素匹配，两份新图集与上轮自动版逐字节一致。原速检查六段动作，浏览器另核对 144 帧自动列像素校验值。117 项无库、29 项带库、默认构建、175 组规格形变、48 组起点、148 条目抽烘通过。没有改生产逻辑、资产、标注或库。未重建整库。两人来自同系列，未验证贴图、循环接缝、真实眨眼、跨风格迁移或人评收益。
