# 小尺寸下的部件布局

2026-12-15 · 基线 `e21bd25` · [同格上限](part-pilot.md) · [执行规则](../../PLAN.md#执行规则)

保留现有 CPU 光栅化。让作者或 AI 选择部件在目标尺寸下的画法，先用现有配方验证。斜视时，能与发缘区分开的一个点可能比挤出两个点更好。只横移一格，仅在一个角色上增加了可用位置。若现有配方都读不清，优先对照同一小块里的笔画和留白，暂缓整图优化与通用规则语言。

## 有哪些可借鉴的做法

| 证据 | 已经做到的事 | 对本项目的启发及限制 |
| --- | --- | --- |
| [微软 TrueType 指令示例](https://learn.microsoft.com/en-us/typography/truetype/hinting-tutorial/hinting-and-truetype-instructions)与 [FreeType 小写 e 的反例](https://freetype.org/autohinting/alignment.html) | 相对参考点调整位置，可以要求最小距离。逐笔强化会让小写 e 的内部空间消失。 | 把笔画间距和空隙也当成设计信息。对眼睛，既要有深点，也要看它和发缘之间还有没有足够的肤色。字形有稳定的拓扑，角色还要处理表情与遮挡。 |
| [Mapbox 可变标注位置](https://docs.mapbox.com/help/dive-deeper/optimize-map-label-placement/)与 [ArcGIS 建筑冲突消解](https://pro.arcgis.com/en/pro-app/3.6/tool-reference/cartography/how-resolve-building-conflicts-works.htm) | 前者按优先顺序试几个锚点，无处可放就不显示。后者按重要性、最小尺寸和障碍调整符号。 | 让一个部件提供少数有意义的备选，允许放弃。地图缩放时可以优先试上次的位置，动画中仍须重查当帧，尤其是闭眼和手挡脸。 |
| [Grabli 等的可编程非写实绘制](https://publications.csail.mit.edu/abstracts/abstracts05/fredo3/fredo3.html)与 [El Mqirmi、Aigerman 的视角相关编辑](https://martin-elmqirmi.github.io/view_dependent_deformation_fields_project_page/) | 前者从三维场景提取可供绘制的线，再让风格模块挑选、连接和绘制。后者允许在几个视角给三维物体指定不同二维形变。 | 复用投影与可见性，在小范围内改变画法。先验证固定视角，连续形变不能直接决定一个整数像素何时出现。 |
| [Gerstner 等，§5.2](https://cragl.cs.gmu.edu/pixelate/pixelated_image_abstraction-journal-300dpi.pdf) | 用户限制输出格能用哪些颜色，后续迭代会重新分配邻近输入样本。 | 干预可以影响局部区域的分配。论文研究静图。标注要随三维来源走，不能把某个屏幕坐标的颜色永久锁住。 |
| [Kuo 等，§4、§5.2](https://purehost.bath.ac.uk/ws/files/148567276/paper1228_CRC_nocopyright.pdf) | 以像素图和关键帧变形为输入，优化特征线形状与帧间变化。作者明确指出线与线之间仍会粘连，无法保证对称。其 50 × 50 狼例的优化平均每帧约 5 秒。 | 只借鉴短序列的候选比较。两点的间距必须显式检查。论文耗时仅说明小画布也可能遇到昂贵的搜索，不能用来预测本项目耗时。 |

以上支持局部规则与创作干预，没有证明任意 GLB 都能自动获得可读的 64 px 表情。更直接的[角色制作实例](feature-workflows.md)还包括按头部朝向选择眼睛图案的开发日志。

## 只读问题

在现有 CPU 采样之后，允许两个相关的点共同选择位置，是否值得列为下一种局部表达手段？最便宜的对照是保持同格，复用原样、A、B、AB 四版。只查正装女士、休闲女孩和国王已经开放的 Idle、Walk。固定原库斜视、64 px、每段 24 帧、已确认的两处来源和允许承接面。庄园领主与维修工的裁决样本不参与。只重采并计数，不生成成品或改变生产成本。

1. 先复核原口径。原有点不动。新增点必须在有本来源可见样本、前景覆盖至少一半、胜出色的精确来源都获准的格子。两点至少在一轴相差两格。先忽略票数、面积、对比与候选排序。无法复现 41/144 就停查基线。
2. 单独定义适用于这批近水平双眼的约束。左右顺序服从两源可见样本的横向重心，横距至少两格，纵距至多一格。先同格，再允许其中一个新增点从合格原位水平挪一格，目标仍要通过前景与承接面检查。逐帧比较有无解。
3. 检查新增机会对限制的敏感性。只对移动点追加两项检查，目标格 64 个样本全部属于允许承接面，中心到该来源可见重心的距离不超过一像素。最后再检查两处新增点各自是否满足现有总面积范围 8–128 个样本。若保守条件下没有跨角色增量，就不优先做移位。即使有增量，也只说明存在位置，不能作为画质、跨帧稳定或遮挡正确的证明。

**追加诊断。** 双点在保守条件下无增量。拆开检查没有合格起点和各项限制的影响。另查原先确定的斜视单点 A、A、B（21 倍），有没有与相似颜色贴在一起的风险。在当前已表达位置的上下左右，若有前景与目标色最大 RGB 通道差小于 48，就标为近色相邻。沿用[现有距离](../../src/pipeline/render/resolve.js)，仅作复核提示。固定这一眼的实际颜色，查其余同格候选或保守横移能否避开近色，不试其他阈值。若没有机会就保留这个反例，不能从点数推断可读性。

## 结果

每项记录至少存在一对位置的帧数。原口径与新增左右、高度约束的同格计数一致。此前[实烘](part-pilot.md)中 16 倍、64 倍均只有 16/144 帧得到双点。

| 每人 48 帧 | 同格 | 可横移一格 | 保守横移 | 同格加面积 | 保守横移加面积 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 正装女士 | 7 | 7 | 7 | 4 | 4 |
| 休闲女孩 | 8 | 8 | 8 | 8 | 8 |
| 国王 | 26 | 37 | 26 | 13 | 13 |
| 合计 | 41 | 52 | 41 | 25 | 25 |

同格无解的 103 帧中，22 帧至少有一处找不到合格起点，其余 81 帧两边各自都有位置，放在一起就太近。宽松横移新增的 11 帧全是国王。单加重心距离限制还多 9 帧，单加目标格 64 个样本全部获准的要求就不再增加。该要求是本次用来探测边界的保守假设，会排除混合表面，不能据此断定这 11 帧都被遮挡。没有检验纵移、同时移两点、改头部比例或重画局部。

下表只看选定的一眼。“眼点已表达”包含现成贡献或 21 倍补点。后两列固定其颜色，忽略备选格的票数、对比与排序，仍须有合格起点。读取的是最终遮罩与描边之前的颜色，近色也可能来自眉毛或其他细节。

| 每人 48 帧 | 眼点已表达 | 现位置无近色相邻 | 任选同格候选可避开近色 | 再允许保守横移 |
| --- | ---: | ---: | ---: | ---: |
| 正装女士 A | 48 | 9 | 15 | 15 |
| 休闲女孩 A | 48 | 48 | 48 | 48 |
| 国王 B | 48 | 48 | 48 | 48 |

正装女士的 39 帧近色相邻中，即便改选落点也只有 6 帧能避开。其余 33 帧值得在原尺寸、原速下看是否难读。不能把相邻等同于粘连，更不能据此授权擦除刘海、眉毛或手。没有人工评分，未测闭眼与转身。

## 怎样控制复杂度

1. [现有 CPU 投影](../../src/pipeline/render/raster.js)继续提供来源、深度、覆盖和可见颜色。64² 是 4,096 个输出格，4 × 4 和 8 × 8 对应 65,536 和 262,144 个采样位置，还要算三角形覆盖。复用同一姿态的结果，避免为每种画法重烘三维。
2. [现有标注](../../src/pipeline/render/details.js)已定义来源、谁可以让位、权重。先由 AI 或作者选原样、A、B、AB，复用现有配方。审核时把点与周围的空隙一起看。徽章可以看中心与边框，扣子看与衣襟的区分。后两个是迁移设想，尚无测试。
3. 若四版都有稳定的可读性问题，才比较一个局部图案。作者一次指定主点、希望留空的相邻位置和允许变化的来源。先将留白用作选版偏好，遇到未授权的发缘、手、真实闭眼或可见性不明，保持原画。改周围颜色须另有明确授权，不扩大现有 `over` 的含义。
4. 若单帧已有好候选但跨帧反复切换，才参考[遮罩的动态规划](../../src/pipeline/render/output.js)按部件比较一小段。限制相对头部的不必要跳变，真实表情、转身或遮挡切断延续。24 帧每帧最多 4 个候选，非循环段最多比较 23 × 4² = 368 次相邻组合。循环段可固定首项逐一求解并核对尾首。这里仅算状态转移，未测候选生成或端到端耗时。

先按[既定选版试验](part-pilot.md#最小落地与停止条件)裁决。若现有选版够用，到此为止。后续实现沿用[成本对照](details.md#复验)，相同 CLI 中位耗时不超过基线 1.5 倍，峰值 RSS 增量不超过 64 MiB。未做 CPU 与 GPU 竞速。

## 复验

按[初始化说明](../init.md)准备库。在仓库根目录用 Node.js 22.23.5 运行。先跑已有集成测试，四项通过。下列只读统计使用与[夹具](../../tests/fixtures/eye-positions.js)相同的纯色来源与镜头。每行先是原口径、双点表的五列、缺合格起点、横移仅加全格授权、横移仅加重心距离，竖线后为单点表的四列。

```sh
node --test tests/integration/details.test.js
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { resolveInput } from './scripts/cli/sources.js'
import { makeScene } from './src/bake.js'
import { captureGeometry } from './src/inputs/cache.js'
import { fitRegions } from './src/pipeline/motion/rigid.js'
import { cacheRaster } from './src/pipeline/render/raster.js'
import { observeDetails } from './src/pipeline/render/details.js'
import { applyLayout } from './src/pipeline/render/layout.js'
import { primitiveMap, colorDistance } from './src/pipeline/render/resolve.js'

const actors = {
  'womgl-formal': [['0/1/1','0/0/0','0/0/3'], ['0/1/3','0/0/0']],
  'womgl-casual': [['2/2/0','2/0/0','2/0/1'], ['2/2/1','2/0/0']],
  'mengl-king': [['2/3/0','2/0/0','2/0/1'], ['2/3/1','2/0/0']]
}
const n=64, X=q=>q%n, Y=q=>Math.floor(q/n)
const at=(q,i,d)=>(Y(q)*d+Math.floor(i/d))*n*d+X(q)*d+i%d
function choices([id,...over],sample,grid,dense,primitive) {
  const kept=[], slots=[], allowed=new Set(), clear=new Set()
  let count=0, x=0, y=0
  for (let q=0;q<n*n;q++) {
    let seen=false, clean=true
    for (let i=0;i<64;i++) {
      const k=at(q,i,8), tag=dense.faces[k] && dense.tags[k]
      if (!over.includes(tag)) clean=false
      if (tag!==id) continue
      count++; seen=true
      x+=(k%(n*8)+0.5)/8
      y+=(Math.floor(k/(n*8))+0.5)/8
    }
    if (sample.cover[q]<0.5 || !sample.face[q]) continue
    const win=new Set()
    for (let i=0;i<16;i++) {
      const k=at(q,i,4)
      if (primitive[grid.faces[k]]===primitive[sample.face[q]] && grid.rgba[k]===sample.color[q])
        win.add(grid.tags[k])
    }
    if (win.has(id)) kept.push(q)
    if (!win.size || ![...win].every(tag=>over.includes(tag))) continue
    allowed.add(q)
    if (seen) slots.push(q)
    if (clean) clear.add(q)
  }
  assert.ok(count>0)
  x/=count; y/=count
  const fixed=kept.length?kept:slots
  const moved=kept.length?[]:slots.flatMap(q=>[q-1,q+1].filter(v=>Y(v)===Y(q)&&allowed.has(v)))
  const clean=moved.filter(q=>clear.has(q))
  const close=moved.filter(q=>Math.hypot(X(q)+0.5-x,Y(q)+0.5-y)<=1)
  const tight=close.filter(q=>clear.has(q))
  return {fixed,moved,tight,clean,close,x,kept,area:!!kept.length || (count>=8 && count<=128)}
}
let total=0
for (const [actor,pins] of Object.entries(actors)) {
  const sums=Array(9).fill(0), single=Array(4).fill(0)
  const index=actor==='mengl-king'?1:0, [detail,...over]=pins[index]
  for (const clip of ['Idle','Walk']) {
    const {options}=await resolveInput({source:'library:'+actor,clip},process.cwd())
    const world=await makeScene({...options,frames:24,size:n,details:'scan'})
    const cache=captureGeometry(world,24), fit=fitRegions(cache,world.camera,n)
    const {primitive}=primitiveMap(cache)
    const collect=observeDetails(n,4,primitive,[detail],fit.faces)
    const [base,fine]=[4,8].map(d=>cacheRaster(cache,fit,world.camera,n,d))
    for (let t=0;t<24;t++) {
      base.project(t); fine.project(t)
      base.raster(true,({sample,grid,refined})=>fine.raster(true,({grid:dense})=>{
        assert.ok(!refined)
        const [a,b]=pins.map(p=>choices(p,sample,grid,dense,primitive))
        const any=(u,v,test)=>u.some(i=>v.some(j=>test(X(i)-X(j),Math.abs(Y(i)-Y(j)))))
        const gap=(dx,dy)=>dx*Math.sign(a.x-b.x)>=2 && dy<=1
        const prev=any(a.fixed,b.fixed,(dx,dy)=>Math.abs(dx)>=2 || dy>=2)
        const same=any(a.fixed,b.fixed,gap)
        const withMove=k=>same || any(a[k],b.fixed,gap) || any(a.fixed,b[k],gap)
        const strict=withMove('tight'), size=a.area&&b.area
        const values=[prev,same,withMove('moved'),strict,same&&size,strict&&size,
          !a.fixed.length||!b.fixed.length,withMove('clean'),withMove('close')]
        values.forEach((v,i)=>sums[i]+=Number(v))
        const part=[a,b][index], layout=collect(sample,grid,null,{},dense)
        const {color,details:{edits}}=applyLayout(sample.color,layout,[{detail,over,weight:21}])
        assert.equal(edits.length+part.kept.length,1)
        const q=part.kept[0]??(edits[0].y*n+edits[0].x)
        assert.ok(part.fixed.includes(q))
        const clear=v=>[v-n,v+n,v-1,v+1].every(w=>
          Math.abs(X(w)-X(v))>1 || !(sample.cover[w]>=0.5) || colorDistance(color[q],sample.color[w])>=48)
        const isolated=clear(q), baseOK=part.fixed.some(clear), movedOK=baseOK||part.tight.some(clear)
        const mark=[true,isolated,baseOK,movedOK]
        mark.forEach((v,i)=>single[i]+=Number(v))
      }))
    }
  }
  console.log(actor,sums.join(' '),'|',single.join(' '))
  total+=sums[0]
}
assert.equal(total,41)
JS
```
