# 视觉结构解析的取舍

2026-12-16 · 基线 `71835c0` · [上轮的三维点回投](structure.md) · [数值与复验](#实测)

**建议在投票前读出可见表面的相对关系，投票后再检查这些关系表达得怎样。** 第一版保留轮廓、前后次序、色块交界和夹在两侧之间的窄带。用动作串起一小段可信的观察。几何内线可以解释一部分交界，无法独自承担解析。保留现有成品，不启用自动描边、自动压暗或补点。

最有区分力的反例来自正装女士出拳第 12 帧。成品两格同为深棕。按 32 档观察从上格中心附近向下格中心附近的 32 列，**29 列经过眉、肤、眼，2 列发生眉眼直接接触，1 列只经过头发和皮肤**。只问“这两块是否接触”会答是，只看成品颜色会答“只有一块”。两种回答都丢失了大部分列上的分隔。这里没有证明整只眼睛周围有完整的缝，也没有证明塞得下一格肤色。

## 研究依据

| 可借鉴的结果 | 对 SpriteLoom 的取舍 |
| --- | --- |
| [Wagemans 等关于知觉组织的综述](https://pubmed.ncbi.nlm.nih.gov/22845751/)讨论接近、相似、良好连续、共同运动和图底归属。[Cole 等的绘画实验](https://gfx.cs.princeton.edu/pubs/Cole_2008_WDP/cole_2008_wdp.pdf)中，画师在遮挡轮廓上的选择尤其一致，轮廓外还大量利用图像明暗梯度。 | 先问观众要看清哪两个部分、谁在前、哪一笔跟谁一起动。外轮廓和动作遮挡有较强先验。线稿研究不能提供像素动画的通用对比阈值。 |
| [RINDNet](https://openaccess.thecvf.com/content/ICCV2021/papers/Pu_RINDNet_Edge_Detection_for_Discontinuity_in_Reflectance_Illumination_Normal_and_ICCV_2021_paper.pdf)把边的来源分为反射率、光照、法线、深度四类。[Blender Freestyle](https://docs.blender.org/manual/en/3.6/render/freestyle/view_layer/line_set.html)也将可见性、轮廓、折角、材质界和作者标记分开选择。 | 直接读模型、贴图、光照计算和深度缓冲。允许一条边同时有几种证据。几何连通块号仅供寻址。当前光照是顶点受光插值后分成四档，只能声称找到了受光分界，不能推断出物理投影或完整材质反射。 |
| [OpenEXR Deep IDs 规范](https://openexr.com/en/latest/DeepIDsSpecification.html#cryptomatte-comparison)指出覆盖份额本身不包含深度顺序及各对象颜色。[Arbeláez 等](https://www2.eecs.berkeley.edu/Research/Projects/CS/vision/grouping/papers/amfm-cvpr2009.pdf)把定向轮廓与多尺度区域联系起来。 | 同格里 50% 的肤色可以是分隔两笔的细条，也可以全在一侧。留下局部排列和两侧信息，按屏幕连续性组成短段。暂缓全图分水岭、完整区域层级和多层深度存储。 |
| [Kalnins 等](https://doi.org/10.1145/1201775.882355)指出轮廓在相邻帧间不一定有明确对应。[Active Strokes §4–6](https://gfx.cs.princeton.edu/pubs/Benard_2012_ASC/Benard_2012_ASC.pdf)先用运动场预测，再贴合当帧特征，允许切分、合并，绘制路径另行表达。 | 用三维运动预测搜索位置，下一帧必须自行提供证据。区别贴在材质上的接缝和转头时滑过脸颊的外轮廓。先做短段匹配，暂缓弹性曲线求解。 |
| [Gerstner 等](https://cragl.cs.gmu.edu/pixelate/journal.html)在静态像素抽象中联合处理特征映射与色板并允许人工约束。[Shading Rig](https://lohit.dev/assets/papers/ShadingRig_TOG.pdf)为三维角色提供随光向变化的受光编辑。 | 将重要性和风格选择留给布局或创作层。高密投票、模型本色和作者指定的目标是三种不同参照，不能相互冒充。 |

这些工作分别支持分类、分组、跟随和干预，未验证本文的组合。通用图像分割和光流适用于只剩视频的情形。这里保有模型与动画，优先复用真实来源和投影。若以后遇到共享材质、复杂贴图或连成一体的身体，AI 可帮助命名或建议区域，仍由当前姿态重新验证可见性。

## 最小设计

### 先分清三件事

| 层次 | 例子 | 输出与边界 |
| --- | --- | --- |
| 观察到的结构 | 前臂挡住衣服，发缘挨着眉毛，眼与眉之间有窄肤色带 | 记录两侧、次序、支持范围、第三来源和冲突。可见性不明时允许未知。 |
| 成品表达的差异 | 原有窄带消失，明暗反向，原位变化但邻格仍有同一色对 | 记录消失、粘连、偏移、弱化及反证。明暗变化可能是有意的立体塑形。 |
| 重要性与改动权限 | 希望读出朝向、手的动作，允许简化次要缝线 | 先看交付目的和创作标注，再决定是否试另一种画法。高置信的缝不自动获得高权重。 |

分开保存这三件事，才能解释“看得到细缝，但不值得画”与“重要、却没有安全落点”。第一版无需合成一个总分。

### 在一帧内保留什么

1. **按目标画幅读投票前的可见样本。** 在 [cacheRaster](../../src/pipeline/render/raster.js) 同步观察回调里读 `grid`。虽然回调发生在归并后，仍能同时看到投票前的格内样本和 `automatic` 结果。只读有面号的可见样本。先扫前景与空白变化、相邻子样本的来源或受光变化，以及已有深度和法线线索。包含同一输出格内部的变化。禁止只从成品色差或赢家编号出发，否则已经消失的小块永远进不了候选。
2. **沿边的法向读短剖面。** 将相邻重复来源压成连续段，保留每段宽度和方向。区分 `A → B`、`A → C → B`、`A → 空白 → B` 和多源混杂，同时记录每种次序的支持列数与相邻列是否连贯。两侧同源时仍允许被深度断层、折角或受光档分开。同一材质标签不能合并前后重叠的手和脸。不能从“在另一个位置更靠前”直接判定发生遮挡。
3. **把有共同支持的格边连成短段。** 以共享端点为候选，检查两侧来源和前后次序、方向连续性、两侧是否仍连通。转角处统一两侧朝向。遇到 T 形交汇、对角歧义、第三者插入或前后反转时先截断。保留孤点、细带、末端与内孔作为独立观察。上一轮的 `boundaries` 只检查共享端点，可当宽松对照。
4. **独立检查最终表达。** 看对应色块的有符号明度差、色度距离、分隔带是否仍可通过、邻域能否找到相同关系、轮廓是否断裂。一个角落的接触不能代替整段的宽度分布。用[眼眉间隙检查](feature-gap.md)验证连续性，用[四邻反例](structure.md#跨帧复核)识别改一处会损失什么。保留“真实转光”“证据不足”和“空间不足”等不同结论。

最小记录可以是一条带方向的短段，包含本帧位置、两侧来源集合、可选的中间来源、各条采样路径的宽度与支持、深度次序、法线差、两侧原色和受光档、对应成品格和拒判原因。长段只在端点、转折与中间选少数真实样本做回投。完整数组留在单帧工作区，仅为复核保留局部证据。

### 不同结构怎样跟着动作走

| 结构 | 下一帧怎么找 | 什么情况下放弃延续 |
| --- | --- | --- |
| 材质图案、缝线、眉眼 | 用两侧实际贡献面的重心坐标预测位置，再检查原始来源、邻接和方向。丢票的一侧必须能从可见子样本起追。 | 变为不可见或被挡，来源冲突，分隔实际闭合。不能靠原格颜色跨遮挡补回。 |
| 外轮廓、前后遮挡 | 用前侧运动预估范围，重取当前剪影或前后交界。背景允许更换。 | 前后次序改变、显露或分叉时终止旧段。不要把轮廓钉在原三角面上。 |
| 同一表面上的明暗分界 | 查当前法线与连续受光值，观察分档线相对色块的移动。 | 受光跨档、高光出现或退去时允许变化。上帧的颜色不能充当本帧的颜色票。 |
| 两笔之间的细带 | 跟踪两侧对应范围并在新帧重新量中间带的支持和宽度。 | 两侧相交、第三者插入或采样结论不一致时拆段，闭眼不得强行保持缝。 |

第一版只在真实相邻姿态之间尝试匹配，双向核对，竞争时保留未定。检查短暂变化时才扩到三帧，同时单列从头到尾都弱的关系。重复播放单次动作不产生首尾邻接。源块对也不能充当整条边的永久身份，同两块衣料可能沿多处相接。

### 控制成本与介入范围

- 复用 [来源标识](../../src/inputs/details.js)、[内线](../../src/pipeline/render/inner.js)、[动作时钟](../../src/timing.js) 与 [三维回投](../../src/pipeline/render/trace.js)。现有追踪器的起点由胜出面或胜出色选定，被淘汰的可见样本需要新增起点选择。每点精确验深要检查全部三角面，留给少数有争议的位置。
- 128 格、4 倍采样一帧有 262,144 个位置。若跨 24 帧常驻保留每点一个 32 位来源号，单这一项就要 24 MiB。利用已有面号映射，按行读、按段留。贴图应考虑原始纹素与色组，等色连通块可能碎成噪声。全图 32 倍或每格重扫三角形仅作研究对照。
- 标注可以表达“这两个来源同时可见时，尽量保住中间的肤色”“手在躯干之前时，优先保住手的轮廓”。将关系绑定到有源哈希的部件，附带适用方向、允许让位的来源和禁止改动范围。先沿用已有来源与复核入口作验证。本次没有新增标注格式或命令。
- 评估时依次检查投影事实、成品是否仍表达该关系、原速下能否辨认动作。若要评判画质，固定目标尺寸和背景，随机交换候选左右位置，问观察者哪只手在前、头朝哪边、是否看到闪动，允许无法判断。用人评区分结构测量和观看收益。

## 检查前约定

基线 `71835c0`。要决定第一版结构解析能否只用[现有几何内线](../../src/pipeline/render/inner.js)找出值得检查的材质边界。最省事的办法是沿用内线，备选是另存投票前的可见来源关系。只比较证据，不改生产画面。

- 沿用[原生尺度与上轮读回](structure.md#复验)。开发对照为庄园领主 Punch_Right 第 2 帧衣料接缝 16 条格边和正装女士同动作第 1 帧前臂与衣料 18 条格边。两段均看完整原速。固定读数后留出同两人的 Kick_Right，只作新动作复查。若取景、可见性读回或实际输出对不上，暂停该段，不换样本。
- 按[上轮判据](structure.md#较长的边在受光后变弱)列出明暗减弱与反向的相邻材质格，同时保留原本明度差足够且没有减弱或反向的对照。记录原内线只开深度、只开折角、两者同开时有非零信号的条数，强度均开到 100。只量检测，未画线。另查同一投影的 4 × 4 可见样本，两个格中心之间是否真的有同次序的两源直接接触。即使只有一条采样行也记下，作为较宽松的存在性检验。
- 两个参照段若有整段主要关系用几何找不到、直接接触却能核对，就不把几何设为所有材质边界的前提。若留出中没有同类现象，不推广。来源相邻也不等于作者意图。对照不能证明美感，薄结构、真实转光、遮挡、留白、表情与邻边都要保留。记录耗时与内存，诊断不进默认路径。

**看到首轮结果后的复查。** 接缝 16 条里只有 4 条有几何信号。粗采样也可能跨过一条细缝，把两个源误判为接触。对原来的全部减弱或反向格边，在相同两格、相同来源、相同次序下再用 16、32 档分别重验深度和接触。记录两档均有、两档均无和不一致。单看密度收敛仍不能证明真实曲面接触。把上轮正装女士出拳第 12 帧眼眉的位置作为同色反例另查，不混入统计。这些属于事后检查。

## 实测

128 格、待机首姿高 90 px、单次动作各 24 帧。先按交付时长看两人出拳与右踢，再核对自动成品和可见样本。坐标从零开始，帧号从 1 开始。两个有色相邻格的胜色各取距离格心最近的真实贡献来源。按上轮的 Oklab 明度差判据分组，固有色差绝对值至少 0.10，受光后差值减半或反向列入检查，其余为对照。这个分组会漏掉同色细节、同源内部明暗线和已经消失的笔画。它只用来评估现有检测器的盲点。

**几何列**统计 [innerEdges](../../src/pipeline/render/inner.js) 在指定格边非零的次数。两种线索同开时直接读取组合输出，不能相加。默认内线绘制强度为零，此处只开启检测并用高权重测试，未评价实际描边效果。几何信号可能来自同两格内的另一对表面。

**接触列**在两个格中心附近之间取与原内线相同的四列，每列跨四步。若任一列出现同次序的指定来源直接相邻就计一次。16、32 档按相同空间范围重新光栅化。各档第一和最后一个采样点相对中心有半个子样本偏移，密度改变也会改变采样相位。高密检查固定两侧原来源，不重新选赢家。

### 两段边与一个混合位置

| 开发参照 | 格边数 | 深度 | 法线折角 | 合用 | 4 档直接接触 | 16、32 档均接触 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 领主出拳第 2 帧衣料 | 16 | 1 | 4 | 4 | 15 | 16 |
| 女士出拳第 1 帧前臂与衣料 | 18 | 15 | 15 | 15 | 17 | 16 |

- 领主从 (63, 49) 到下格，三个密度的每一列都直接从 `0/3/0` 到 `0/1/1`，几何无响应。同段 (66, 49) 到下格，4 档四列都只有下片，16 档有 7 列经过两片，32 档有 16 列。粗采样缺证不能否定接缝。
- 女士从 (66, 40) 到下格，前臂 `1/0/2` 与衣料 `1/1/0` 在三档的所有列都直接相邻，深度信号达到 127。沿同段移到 (65, 41) 和下格，4 档一列直接相邻，16、32 档均无直接相邻。32 档有 14 列在两者间经过第三来源 `1/0/0`。这一处不宜靠延长前臂边界补齐。
- 女士第 12 帧从 (68, 30) 到 (68, 31)，成品均为 `#31251c`。深度为 0，折角信号 64，无法说明发生折角的是哪两笔。下表记录各列从上到下压缩连续重复来源后的顺序。眉为 `0/1/0`、眼为 `0/1/1`、肤为 `0/0/0`、发为 `0/2/1`。

| 采样密度 | 眉肤眼 | 发眉肤眼 | 眉眼 | 发眉眼 | 发眼 | 发肤 | 含眉肤眼的列 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 2 | 0 | 1 | 0 | 1 | 0 | 2 / 4 |
| 16 | 11 | 3 | 0 | 1 | 0 | 1 | 14 / 16 |
| 32 | 22 | 7 | 0 | 2 | 0 | 1 | 29 / 32 |

### 原速四段的排查

| 动作 | 待查格边 | 合用有信号 | 4 档接触 | 4 档接触且合用无信号 | 16、32 档均接触且合用无信号 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 庄园领主出拳 | 487 | 198 | 432 | 250 | 278 |
| 正装女士出拳 | 193 | 135 | 166 | 31 | 46 |
| 庄园领主右踢 | 377 | 187 | 328 | 160 | 173 |
| 正装女士右踢 | 252 | 199 | 235 | 39 | 42 |
| 合计 | 1,309 | 719 | 1,161 | 480 | 539 |

右踢沿用出拳确定的口径。高密复查为事后分析。4 档有接触的 1,161 条中，16、32 档均有 1,150 条，均无 9 条，两档不同 2 条。4 档无接触的 148 条中，高密均有 76 条，均无 63 条，两档不同 9 条。出现不一致时应保留不确定性。

4 档接触在待查格边中占 1,161 / 1,309（88.7%），在明暗没有减半或反向的对照中占 11,349 / 13,060（86.9%）。**接触有助于解释局部构成，单独用它标记损伤缺乏区分力。** 同一格边会在不同帧重复计入。两个同系列角色，不能作独立人群统计。539 条仅表示在指定两格间有几何检测未报告的投影关系，不能解释为 539 个应补的像素。

## 裁决与下一步

本轮否决把内线强度当作视觉结构的唯一入口，也不按所有接触处自动描线。**下一轮只验一件事，能否在不知道成品赢家时，从可见采样中发现并短时跟随一条被压掉的分隔带。**

从[现有无库夹具](../../tests/unit/structure.test.js)增加一组同覆盖量、不同排列的移动色带。第一组中间色夹在两笔之间，第二组同样面积的中间色挪到外侧。加入真实闭合、第三者遮挡、显露和纯受光变化。独立手写预期，不提供答案位置给提取器。对照只存每格来源份额。先验证单帧次序，再验相邻帧对应与中断，只有在无库条件下能区分两组、遮挡和闭合均不续接、同色丢票仍能检出时，再用新角色和动作复验，并测等待、内存和需复核的条数。若失败则停在按需剖面查询，避免默认全图搜索。

本次只写研究记录和复验脚本。没有训练模型、实现通用边段跟踪、试受光改写或修改烘焙。未测跨风格、纹理、循环、真实闭眼和人工可读性。既有内线和结构测试 12 项、接手检查 31 项（部分重合）、带库 29 项通过。96 帧每个像素均与独立读回的 CLI 交付包一致，两段出拳与上轮自动版逐像素一致，无警告，复核队列为空。本机下列完整复验约 12.84 秒，峰值 RSS 约 326 MiB，包含标定、烘焙、原有三帧追踪和反复局部增采，不能当作新解析器的生产开销。

## 复验

无库执行 `node --test tests/unit/inner.test.js tests/unit/structure.test.js`。有库在根目录执行下列命令。输出里 `focus`、`weak`、`control` 分别为开发段、待查组和对照组。数字依次是格边数、深度、折角、合用、4 档直接接触、接触且合用无信号、至少两列接触且合用无信号、合用有信号但没有指定接触。`4x true/false` 按粗档是否接触分组，后四项是高密均有、均无、两档不同、高密均有且合用无信号。示例另打印各列次序的分布。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs'
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
import {readActionSet} from './tests/fixtures/read-action-set.js'
import {boundaries,studyStructure} from './tests/fixtures/structure.js'
import {cacheRaster} from './src/pipeline/render/raster.js'
import {innerEdges} from './src/pipeline/render/inner.js'
import {fitRegions} from './src/pipeline/motion/rigid.js'
mkdirSync('assets/runs',{recursive:true})
const dir=mkdtempSync('assets/runs/edges-')
console.log(dir)
function bake(name){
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
  job.actions=['Punch_Right','Kick_Right'].map((clip,i)=>({id:['punch','kick'][i],clip,loop:false}))
  const path=dir+'/'+name,r=run(path)
  console.log(name,r.framing.sourceHash,r.errors,r.warnings,r.queue)
  assert.deepEqual([r.errors,r.warnings,r.queue],[[],[],[]])
  return {job,pack:readActionSet(path+'/game')}
}
const projects=['womgl-medieval','womgl-formal'].map(bake)
// Read the same center-to-center strip as innerEdges. Count lanes, not samples.
function support(n,tile,cells,{q,k},d,inspect=false){
  const take=p=>{
    const g=tile(p%n,Math.floor(p/n),d)
    return g.tags.map((tag,i)=>g.faces[i]?tag:null)
  }
  const a=take(q),b=take(k)
  let count=0
  const paths={}
  for(let lane=0;lane<d;lane++){
    const at=s=>{
      const t=s+d/2,j=t%d,index=k===q+1?lane*d+j:j*d+lane
      return (t<d?a:b)[index]
    }
    if(inspect){
      const path=Array.from({length:d+1},(_,s)=>at(s))
        .filter((tag,s)=>!s||tag!==at(s-1)).join(" > ")
      paths[path]=(paths[path]||0)+1
    }
    for(let s=0;s<d;s++)if(at(s)===cells[q].tag&&at(s+1)===cells[k].tag){
      count++
      break
    }
  }
  if(inspect) console.log(q%n,Math.floor(q/n),d,paths)
  return count
}
function report(label,rows){
  const count=f=>rows.filter(f).length
  console.log(label,rows.length,count(e=>e.z),count(e=>e.n),count(e=>e.both),
    count(e=>e.contact),count(e=>e.contact&&!e.both),count(e=>e.contact>=2&&!e.both),
    count(e=>e.both&&!e.contact))
  if(label==='control')return
  for(const c of [true,false]){
    const subset=rows.filter(e=>!!e.contact===c)
    const yes=subset.filter(e=>e.fine&&e.dense)
    const no=subset.filter(e=>!e.fine&&!e.dense)
    console.log('4x',c,yes.length,no.length,subset.length-yes.length-no.length,
      yes.filter(e=>!e.both).length)
  }
}
for(const i of [0,1])for(const {job,pack} of projects){
  const {id,clip,loop}=job.actions[i],n=job.size
  const {options}=await resolveInput({source:job.source,clip},process.cwd())
  const world=await makeScene({...options,size:n,frames:24,loop,framing:job.framing,details:'scan'})
  const tag=world.surfaceRef
  world.surfaceRef=(o,m)=>({...tag(o,m),base:'#'+m.color.getHexString()})
  const cache=captureGeometry(world,24),c=world.camera
  const {frames}=studyStructure(cache,c,pack,id)
  const scale=(c.far-c.near)*32*c.zoom/(c.right-c.left)
  const pass=cacheRaster(cache,fitRegions(cache,c,n),c,n,4,null,{innerDepth:100,innerCrease:100})
  const all=[],focus=job.source.endsWith('medieval')?1:0
  console.log(job.source,clip)
  for(const [t,f] of frames.entries()){
    pass.project(t)
    pass.raster(true,({grid:g,sample,tile})=>{
      const single=(innerDepth,innerCrease)=>innerEdges(g.depth,g.surface,n,4,scale,{innerDepth,innerCrease})
      const z=single(100,0),normal=single(0,100)
      function measure(e,inspect=false){
        const index=e.q*2+(e.k===e.q+1?0:1)
        const lanes=d=>support(n,tile,f.cells,e,d,inspect)
        return {loss:e.loss,z:z[index],n:normal[index],both:sample.edges[index],
          contact:lanes(4),fine:(e.loss||inspect)&&lanes(16),dense:(e.loss||inspect)&&lanes(32)}
      }
      if(!i&&t===focus){
        const top=boundaries(f,n)[0]
        assert.equal(top.length,focus?16:18)
        report('focus',top.map(e=>measure(e)))
        for(const j of focus?[8,11]:[0,3])console.log('example',j+1,measure(top[j],true))
      }
      if(!i&&!focus&&t===11){
        const q=30*n+68,e={q,k:q+n,loss:false}
        console.log('brow/eye',f.cells[q].tag,f.cells[q+n].tag,measure(e,true))
      }
      for(const e of f.pairs)if(Math.abs(e.base.light)>=.10)all.push(measure(e))
    })
  }
  report('weak',all.filter(e=>e.loss))
  report('control',all.filter(e=>!e.loss))
}
JS
```
