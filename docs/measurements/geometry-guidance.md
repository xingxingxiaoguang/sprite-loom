# 哪些信息能让像素角色跨帧保持身份

2026-12-16 · P4 研究问答复核 · [连续可见区域](analytic-visibility.md) · [主计划](../../PLAN.md)

**建议保留三类不同的信息。** 目标尺寸的参考画法说明这个角色的眼睛应该长什么样。三维表面对应说明它随哪个部件移动、这一帧能看到多少。像素布局决定它能在哪些格上出现、与周围笔画如何区分。优先复用投票前已有的来源与几何，按需查连续区域。现在没有证据需要先训练模型。

## 对研究问答的核对

### 角色身份和姿态可以分开验证

[日本情报处理学会第 203 回 CG 研究会第 11 项](https://www.ipsj.or.jp/kenkyukai/event/cg203.html)与 [Visual Computing 2026 的 PS3-03 公开摘要](https://visualcomputing.jp/vc2026/program/poster/)对应吉川隆之的同一题目。最值得借鉴的是两个对照。

- 固定参考图，撤掉引擎给出的辅助渲染通道（AOV），角色身份和配色还能保住，姿势却可能变掉。**参考图提供长相，几何证据提供姿态。** 只把深度和运动送给网络，依然没有指定小尺寸下五官的造型。
- 关键帧交界处的跳变可以下降，可是变化会分散到其他帧。要同时量单次最大跳变和整段累计的多余变化。参考动作真实移动的部分应当保留。

公开摘要还限定了真值运动优于估计光流的条件。这里核到会议记录和摘要，未取得完整报告，不能推断其通道组合、模型规模、训练配方能直接用于硬边像素动画。该实验讨论的是动画风格化。运动矢量描述表面点的位移，角色辨识还依赖画法。

另两项工作补充了如何使用参考。[AniFeats，TVCG 2026](https://pubmed.ncbi.nlm.nih.gov/42262945/)把参考图的局部特征附着在角色网格上，再用动画网格导出的特征图指导视频生成。[Disney Research，SIGGRAPH Asia 2026](https://studios.disneyresearch.com/app/uploads/2026/11/Designing-Animatable-Stylized-Characters-with-Multi-Layer-3D-Gaussians-Paper.pdf)把可变形网格与分层外观结合，允许不同视图的线稿和光照单独编辑。前者使用人体模板，后者面向风格角色创建。两者支持拆分职责的设计思路，都没有验证本项目的低分辨率整数像素。

### 其余路线分别能解决什么

| 工作 | 原文支持 | 对 SpriteLoom 的判断 |
| --- | --- | --- |
| [Voxify3D，CVPR 2026](https://yichuanh.github.io/Voxify-3D/) · [论文 §3、表 2 与局限](https://arxiv.org/html/2512.07834v2) | 六向正交监督，联合深度、透明度、局部 CLIP 特征和离散色板。表 2 的完整模型 CLIP-IQA 为 40.06，去掉 CLIP 损失后 39.23，换成透视后 27.38。作者承认细小面部特征和薄结构仍会丢失 | 上轮只写预印本，现按作者信息更正。表中是整体图像指标，不能解释为某颗纽扣的保留率。可借鉴多视角共同约束和有限色板，明确点名的细节直接检查来源、形状和间隔 |
| [Texel Splatting，2026，§II.E、III.B](https://arxiv.org/pdf/2603.14587) | 固定探针采立方体贴图，按世界空间四边形投屏。相机移动露出的盲区需要补采，仍可闪烁。动态几何列为后续问题 | [现有相机](../../src/inputs/world.js)是正交的。固定朝向下，相机横移对不同深度产生同一位移，骨骼运动却会让各部件相对移动。保留稳定参考系的思想，暂缓立方体贴图 |
| [Surface Fleck Rendering v0.2](https://github.com/ycz15262746/Surface-Fleck-Rendering) | 按 UV 与几何图块有序布点，继承蒙皮、形态键和法线。作者报告面片缝隙、重叠、厚度和可见顺序变化 | 继承表面身份即可。绑定的点可以始终存在，却可能被遮挡、与其他笔画挤在同一格，或者没有足够的像素空间。保留原网格验深，暂缓朝相机铺方片 |
| [精灵插帧](https://arxiv.org/pdf/2610.16423)与[定向生成](https://arxiv.org/pdf/2610.27253) | 前者未评估长序列闪烁，后者在长链上偶有抖动 | 要求整段验证有依据。两篇的实验不能推出所有二维时序方法都必然失败 |

## 在现有管线中从哪里取数

- [几何缓存](../../src/inputs/cache.js)已有每帧的顶点、法线和共享拓扑。[表面追踪](../../src/pipeline/render/trace.js)已有三角面、重心坐标、跨帧重投影和验深。可以对同一表面点求两帧连续屏幕位置的差。当前没有现成的逐像素全帧运动矢量导出。选点若始于胜色，也无法追踪从未赢过的部件。
- [采样](../../src/pipeline/render/raster.js)有逐样本的面号、深度和颜色，开启来源时可读标签。[归并](../../src/pipeline/render/resolve.js)先按图元累积覆盖，再在胜出图元中选代表面。一个图元可包含多个来源。把代表面的运动矢量赋给整格，可能会让眼睛跟着刘海移动。
- 在同一拓扑内用三角面与重心坐标追踪固定图案，跨资产或重新导出后需校验源和绑定。外轮廓随视角滑动，光照分界随法线变，二者都要重新求。保持稳定的是部件身份和画法约定，位置、可见轮廓和受光按当前姿态更新。新露出的部分读取本帧证据，不能用上一帧的颜色补洞。

## 通道对照约定

基线 `66abf20`。要判断按原生像素只存一个表面来源，是否足以让后续画法直接查到每个眼部的当帧证据。最低成本对照为继续使用现有采样缓存。不训练模型、不重画。沿用[上次](analytic-visibility.md)三人六段，128 格、站高 90 格、每段 24 帧，左右眼分别统计，共 288 项。先查星际巡逻员受击，再按相同口径复核其余动作。均为已经看过的反例，不作独立留出。

比较每个目标来源在全帧任一位置出现的次数，以“单眼 × 帧”为单位。分别读取原始和分区补偿投影，比较每格中心一个样本、4 × 4 中现有几何代表面、4 × 4 的所有前层样本。另查 8 × 8。核对原始 4 档有而补偿后无的 20 项，不足则先查基线。只要同一投影下所有 4 档样本里有、整帧所有格的代表面里都没有，就能否定“只留代表面便足以保留这批已采到的来源”。单中心与多点可能互相漏掉对方，不假设各档严格包含。记录脚本耗时和峰值内存。来源计数不能判定美感、眼睛语义、遮挡真值或神经模型能否推断缺失部分。

## 同一批眼部来源能在通道中找到多少

每行两段动作、两侧、各 24 帧，合计行含三人。代表面取所有有前景命中的格，未按最终透明度再筛。全样本只读每个子位置最前方的面，不含被挡的深层。下面四种通道是对现有数据的读取对照，未额外生成运动矢量贴图。

| 角色与投影 | 总项数 | 格心单点 | 4 档代表面 | 4 × 4 全样本 | 8 × 8 全样本 | 4 档有，代表面无 | 4 档有，格心和代表面均无 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 星际巡逻员原始 | 96 | 81 | 65 | 96 | 96 | 31 | 13 |
| 正装女士原始 | 96 | 56 | 37 | 96 | 96 | 59 | 32 |
| 朋克歌手原始 | 96 | 84 | 74 | 96 | 96 | 22 | 4 |
| **原始合计** | **288** | **221** | **176** | **288** | **288** | **112** | **49** |
| 星际巡逻员补偿 | 96 | 76 | 53 | 89 | 90 | 36 | 13 |
| 正装女士补偿 | 96 | 72 | 41 | 94 | 93 | 53 | 21 |
| 朋克歌手补偿 | 96 | 57 | 58 | 85 | 86 | 27 | 14 |
| **补偿合计** | **288** | **205** | **152** | **268** | **269** | **116** | **48** |

**原始的 288 项中，单存代表面会丢掉 112 项已采到的眼部来源。** 例如星际巡逻员受击第 3 帧画面左眼 `2/2/1`，格心没有一个命中，4 档有 14 点、8 档有 60 点。整帧的 4 档代表面里找不到它。即使代表面的深度和位移都精确，也无法用它直接查询这只眼的运动。该结论只针对这两种单来源选择。它不否定按部件单独保存遮罩，也不等于 112 项最终都看不到眼睛。

补偿后 8 档比 4 档多找到 2 项、少找到 1 项。少掉的是正装女士出拳第 13 帧画面右眼 `0/1/1`。两套网格的采样位置不重合。原始和补偿也要分开看，[先前裁切](analytic-visibility.md#实测结果)已表明补偿有时会改变可见几何。

## 对下一次创作实验的建议

沿用[当前裁决](eye-elastic.md#下一次需要的新证据)，先看已知贴眉案例的成品明暗，不先引入训练。如果需要比较画法，可以做一个能分开检验身份和姿态的对照。

1. 选一份目标尺寸、作者认可的眼眉参考。只记录相对头部锚点的笔画、明暗顺序、空白和允许变化的来源，保留原图。整段不逐帧改标。侧转、闭眼或真实遮挡不能沿用正面睁眼。
2. 固定参考和落笔规则，分别给出单代表面与原始投票前的局部来源。保留多来源的格只在有争议处附可见区域、深度、表面坐标和本帧色阶。两版共用同一位置和改写权限。先观察来源和有效候选的变化，避免把候选数增加当成画质改善。
3. 再固定几何与动作，变更一次参考画法。若眼眉风格能改变而视线、眨眼、朝向、遮挡时刻不变，才证明对这段实现了分工。不同方向和新角色另验。优先原尺寸、原速判断，并对每段分别记录最大单次跳变、累计运动偏差、连续误偏的角度和错误显隐。高峰变低但累计误差升高也要报告。
4. 只有在几何和授权都通过、已有可辨方案却难以自动择优时，才值得比较学习式排序。与作者选择和简单规则同批盲测，并记录返工时间。若根本没有合格造型，应调整空间分配或参考画法。

## 复验

需要[本批库](../init.md#本批离线复现标识)。仅在脚本中按已知来源做诊断。清除缓存的 `details` 关闭附加扫描，不改变已经附在几何批次上的来源函数。下列命令直接读子样本标签，并与面号回查的来源核对。按角色输出的七个数字与表中七个数字列一致。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolveInput } from './scripts/cli/sources.js'
import { makeScene } from './src/bake.js'
import { captureGeometry } from './src/inputs/cache.js'
import { fitRegions } from './src/pipeline/motion/rigid.js'
import { cacheRaster } from './src/pipeline/render/raster.js'

const n = 128, rows = []
for (const [id, eyes, clips] of [
  ['scifi', ['2/2/0','2/2/1'], ['HitRecieve','Interact']],
  ['formal', ['0/1/1','0/1/3'], ['Punch_Right','Wave']],
  ['punk', ['2/4/0','2/4/1'], ['Kick_Left','Interact']]
]) {
  const job = JSON.parse(readFileSync('jobs/native-size.json'))
  job.source = 'library:womgl-' + id
  job.actions.length = 2
  const check = () => JSON.parse(execFileSync(process.execPath,
    ['scripts/cli/spriteloom.js','project','-'], {input:JSON.stringify(job)}))
  const view = check()
  job.pixelsPerUnit = 90 * view.pixelsPerUnit / view.views[0].projected[0].first[1]
  const framing = check().framing
  for (const clip of clips) {
    const {options} = await resolveInput({source:job.source,clip}, process.cwd())
    const w = await makeScene({...options, size:n, framing, frames:24, loop:false, details:'scan'})
    const c = captureGeometry(w, 24), fit = fitRegions(c, w.camera, n)
    const tags = []
    for (const l of c.layouts) for (const b of l.batches) {
      assert.ok(!b.sample)
      for (let i = b.start; i < b.start + b.count; i += 3)
        tags[l.faceStart + 1 + i/3] = b.source.tag(i)
    }
    const frames = Array.from({length:24}, () => ({}))
    for (const [space, motion] of [['raw',null],['fit',fit]]) for (const s of [1,4,8]) {
      const pass = cacheRaster({...c, details:null}, motion, w.camera, n, s)
      for (const [t, row] of frames.entries()) {
        pass.project(t)
        pass.raster(true, ({grid, automatic}) => {
          const seen = new Set()
          let hits = 0
          for (let k = 0; k < grid.faces.length; k++) {
            if (!grid.faces[k]) continue
            const tag = grid.tags[k]
            if (eyes.includes(tag)) {
              assert.equal(tag, tags[grid.faces[k]])
              seen.add(tag)
              if (tag === eyes[1]) hits++
            }
          }
          if (id==='scifi' && clip==='HitRecieve' && t===2 && space==='raw')
            console.log('scifi 3 left', s, hits)
          row[space+s] = seen
          if (s===4) row[space+'Rep'] = new Set(Array.from(automatic.face, f => tags[f]))
        })
      }
    }
    for (const [t, row] of frames.entries()) for (const eye of eyes) {
      const item = {id,clip,t:t+1,eye}
      for (const [key, set] of Object.entries(row)) item[key] = set.has(eye)
      rows.push(item)
    }
  }
}
assert.equal(rows.filter(r => r.raw4 && !r.fit4).length,20)
for (const group of ['scifi','formal','punk','all']) for (const s of ['raw','fit']) {
  const r = rows.filter(x => group === 'all' || x.id === group)
  const count = key => r.filter(x => x[s+key]).length
  console.log(group,s,r.length,...[1,'Rep',4,8].map(count),
    r.filter(x=>x[s+4] && !x[s+'Rep']).length,
    r.filter(x=>x[s+4] && !x[s+1] && !x[s+'Rep']).length)
}
console.log(rows.filter(r => r.fit4 && !r.fit8))
JS
```

另一次直接以三角面号映射来源的复核与本表公共字段一致。Node 22.23.5 下，上述命令实测约 6.30 秒、峰值 RSS 约 197 MiB，含标定和两种投影三档采样。未改生产代码、资产或图集。没有进行神经训练、动作主观盲评或全库测试，不能据此断言某类模型或某种画法的质量。
