# 同面预过滤为何抹掉金色

2026-12-15 · P2 试验已撤回 · [主计划](../../PLAN.md) · [取证](votes.md) · [九段对照复验](#复验) · [后续离散面积试验](area.md)

**保留 P0。** 同面平均能减轻流星号循环接缝的明暗跳变，却也把面板上的一格金色连续三帧选成灰白。第 16 帧，保持其余 63 票不动，仅恢复被平均掉的一票金色，赢家就从灰白回到金色。深度、三角面和光照档都没有变。同一面内部仍有不同的纹理颜色，先平均再投票会改变它们的相对支持度。

## 先看两处实际交付

三版都用库内取景、64 × 64、24 帧。流星号 Hover 时长 2.88 秒。帧从 1 开始，坐标从左上角 (0, 0) 开始。取成品图集的画布颜色。过滤后的平均色可能没有对应的单个纹素，不能把试验版追踪的代表点当成该色的唯一来源。

| 位置 | P0 基线 `ab042f4` | A 随格缩小 `d8a7b65` | B 固定范围 `6b6087e` |
| --- | --- | --- | --- |
| 接缝第 24、1、2 帧 (20, 22) | #dfd8d4 → #4c4440 → #dfd8d4 | #ddd6d3 → #968e8a → #968e8a | #98918d → #948d89 → #9a938f |
| 金色第 15、16、17 帧 (22, 35)、(22, 35)、(22, 36) | #bc892b → #ac7d2b → #a37623 | #a37623 → #a37623 → #a37623 | #dedbd9 → #dcd8d6 → #dfdbd8 |
| 转光第 4 帧 (25, 22) | #a87924 | #aa9176 | #a87924 |
| 遮挡前第 20 帧 (41, 36) | #7d7775 | #393938 | #393938 |

接缝三帧最大通道跨度从 148 降到 6。B 的金色位置同样很稳定，但灰白已取代原有细节。这种损失不会触发单帧闪回。第 4 帧有真实受光变化，第 20 帧的表面点下一帧被遮挡，不能把所有变化计为损伤。

### 第 16 帧只换一票

同一像素的 64 个增采位置都可见，属于同一绘制批次。P0 金色 #ac7d2b 得 815 分，A 金色 #a37623 得 720 分。B 的胜色 #dcd8d6 有 4 张精确票来自面 992，近色支持共 668 分，最强金色 #a37623 得 638 分。独立的 16 × 16 与 32 × 32 点采样参照都选 #a37623。

在 8 × 8 网格的 (5, 0)，面 945 在对应的 16 × 16 网格里有三个同面样本。A 只覆盖 (10, 1) 的 #a0752b。B 还纳入 (10, 2)、(10, 3) 的两份 #454544，平均得到 #63553c。它对金色 #a37623 的贡献由 40 降至 0。只把这一票还原，金色变为 678 分，灰白仍是 668 分。这个反事实解释了该帧为何能翻转，不能外推为其他位置的唯一成因。

[带库测试](../../tests/integration/surface.test.js)原来只检查红、绿、蓝依次递减，暖灰也会通过。现在还要求该金色的红蓝差至少 48，沿用强色差尺度。B 在第 15 帧以 RGB (222, 219, 217) 失败。撤回后原三帧差值为 145、129、128。该约束只用于验收。

## 试验条件与整段复查

- [无库夹具](../../tests/unit/surface.test.js)用真实纹理表示白色占四分之一的细条纹，每像素横跨 16 个纹素。逐次移动 1/16 像素，4 × 4 白色样本为 16、0、0、0，16 × 16 恒为 64。另改相邻 UV 岛、间隔色并插入一次真实亮帧。A 和 B 都通过均值 #404040 的试验断言。撤回后保留对原始采样、接缝隔离和短亮帧的测试。
- 只处理屏幕采样格沿任一轴映射到至少两个纹素的表面。按当帧深度重采 16 × 16，限同面、同光照档，逐通道平均已着色的 RGB，有效样本为空时沿用原色。4 × 4 基础格、8 × 8 增采、几何归属、近色计票和过半直出沿用 P0。
- A 的积分边长随增采从 1/4 像素缩至 1/8。六段新增的 156 处中，150 处在同帧回放基础票时没有出现。仅凭此不能归因于范围变化。B 只将增采积分范围固定在所属 1/4 像素格。两版在增采前都为 252 处。B 最终新增 117 处，其中 82 处在增采前没有出现。
- [比较脚本](#复验)校验来源、设置、布局与透明度，再对实际图集按帧号和坐标取差集。六段悬停仅抵消整像素平移。连续三格均可见，首尾最大通道差不超过 8，中间分别相差至少 48 记为候选。只在循环动作上跨首尾。旋转、受光与遮挡也能触发，六艘共用悬停编排。

| Hover | P0 | A | A 消失 / 新增 | B | B 消失 / 新增 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Striker | 39 | 44 | 33 / 38 | 21 | 37 / 19 |
| Challenger | 49 | 48 | 40 / 39 | 20 | 46 / 17 |
| Zenith | 38 | 28 | 35 / 25 | 24 | 37 / 23 |
| Bob | 20 | 17 | 16 / 13 | 23 | 14 / 17 |
| Pancake | 46 | 36 | 32 / 22 | 28 | 38 / 20 |
| Dispatcher | 44 | 24 | 39 / 19 | 21 | 44 / 21 |
| 合计 | 236 | 197 | 195 / 156 | 137 | 216 / 117 |

六段共 66,942 个前景格次。A 改色 45,306 处，强色差 1,158 处。B 改色 55,496 处，强色差 2,381 处。核对同步原速和原尺寸图，挑战者号舱盖与薄亮边仍在，无法据候选数认定细节改善。法师 Running_A 眼睛仍可辨，16,820 个前景格次中 A、B 分别有 1、3 处强色差。人偶 Sitting_Idle_Loop 和远行者 HitRecieve 都逐格不变，仍有 6、24 张不同画面。这三段有形变，脚本只统计屏幕坐标，未并入悬停比较。

九段分别在原姿态与[同姿态微移](../../scripts/library/probe.js)后独立拟合，检查原始和补偿两种投影。三版的覆盖、面号和运动归属逐格一致。微移前后显隐差均为 5,976 处。两边均可见时强色差依次为 6,669、6,639、6,680 处。B 在这项检查中没有改善。

## 成本和退出

本机 Node.js 24.13.0，九段一次完整 CLI 烘焙含进程启动与写出，独立进程交替三轮，各用新目录。`/usr/bin/time -l` 记录实际时间和最大常驻内存。预算为中位耗时不超过各自基线的 2 倍，最高 RSS 增量不超过 64 MiB，无逐段人工准备或手修。

| 试验 | 同批基线三次（秒） | 试验三次（秒） | 中位耗时比 | 最高 RSS 变化 |
| --- | --- | --- | --- | --- |
| A | 7.10 / 6.19 / 6.46 | 16.32 / 15.46 / 15.88 | 15.88 / 6.46 ≈ 2.46 | +4.8 MiB |
| B | 5.88 / 5.93 / 5.90 | 13.94 / 13.89 / 14.05 | 13.94 / 5.90 ≈ 2.36 | −0.9 MiB |

两版都超时。B 在开放集已损失关键细节，停止成本优化和扩围。留出 biggl-bunny 的 Duck 与 blobgl-orc 的 Dance 仅核对来源和轨道，未用候选渲染。没有做全库候选重建、盲评、返修计时或引擎性能比较。加速同一计算仍会选中灰白。

`2fbb49e` 恢复生产实现。复算三版的 27 张图集均与首次结果逐字节相同，恢复后九段与 P0 逐像素一致。保留本轮作为反例。若将来有办法在同面内保留不同色群各自的面积支持，先重验这个像素、接缝和真实亮点，再判断是否重开。当时按[路线](../../PLAN.md#路线与裁决节点)转 P3。随后按用户要求重开，见[离散面积试验](area.md)。

## 复验

无库只需 `node --test tests/unit/surface.test.js tests/unit/trace.test.js`。整段测量先按[初始化说明](../init.md)准备角色库和依赖，使用包含以上提交的 Git 历史。从仓库根目录执行，临时导出到忽略目录，保持当前工作区和角色库不变。

```sh
npm run library:check
mkdir -p assets/runs
r=$(mktemp -d assets/runs/replay-XXXXXX)
for rev in ab042f4 d8a7b65 6b6087e; do
  mkdir -p "$r/$rev"
  git archive "$rev" src scripts package.json | tar -xf - -C "$r/$rev"
  git archive 390edb4 tests/footprint.js jobs/footprint.json jobs/votes.json | tar -xf - -C "$r/$rev"
  node "$r/$rev/scripts/cli/spriteloom.js" bake "$r/$rev/jobs/footprint.json" "$r/$rev/out" > "$r/$rev/report.log"
  node "$r/$rev/scripts/cli/spriteloom.js" trace "$r/$rev/jobs/votes.json" > "$r/$rev/votes.json"
  node "$r/$rev/tests/footprint.js" "$r/ab042f4/out" "$r/$rev/out" --probe > "$r/$rev/diff.json"
done
node - "$r" <<'JS'
const assert = require('node:assert/strict')
let geometry
for (const rev of ['ab042f4', 'd8a7b65', '6b6087e']) {
  const rows = require('./' + process.argv[2] + '/' + rev + '/diff.json')
  const g = rows.map(r => r.probe.geometry)
  assert.deepEqual(g, geometry ??= g)
  const ships = rows.filter(r => r.rigid)
  const sum = (fn, set = ships) => set.reduce((s, r) => s + fn(r), 0)
  console.log(rev, sum(r => r.flashes[1]), sum(r => r.removed.length), sum(r => r.added.length),
    sum(r => r.probe.coarse), sum(r => r.probe.addedOnlyAfterRefinement),
    sum(r => r.probe.strong, rows), sum(r => r.probe.alpha, rows))
}
JS
```

输出依次是悬停候选、消失、新增、增采前候选、增采才出现的新增位置，以及九段微移强色差和显隐差。`diff.json` 保留各段新增、消失的 `帧,x,y` 列表。只比较两次交付可省略探针，执行 `node "$r/ab042f4/tests/footprint.js" <基线输出目录> <候选输出目录>`。探针需从相应版本运行，先断言实际交付与复算一致，再核对几何摘要。

### 重放单票对照

接上面的 `r`，只在本次测量的临时副本中读取第 16 帧，独立替换投票数组副本的一项。输出先列出面号、三个样本位置和颜色，再列该票、赢家、金色与灰白支持分。

```sh
node --input-type=module - "$r" <<'JS'
const load = path => import('./' + process.argv[2] + '/6b6087e/' + path)
const { makeScene } = await load('src/bake.js')
const { captureGeometry } = await load('src/inputs/cache.js')
const { fitRegions } = await load('src/pipeline/motion/rigid.js')
const { cacheRaster } = await load('src/pipeline/render/raster.js')
const { colorVote, centerFirst } = await load('src/pipeline/render/resolve.js')
const { resolveInput } = await load('scripts/cli/sources.js')

const { options } = await resolveInput({ source: 'library:shipsgl-striker', clip: 'Hover' }, process.cwd())
const world = await makeScene(options)
const cache = captureGeometry(world, 24)
const pass = cacheRaster(cache, fitRegions(cache, world.camera, 64), world.camera, 64, 4)
const hex = c => [0, 8, 16].map(s => ((c >> s) & 255).toString(16).padStart(2, '0')).join('')
pass.project(15)
pass.raster(true, ({ fine, tile }) => {
  const start = (35 * 512 + 22) * 8
  const indices = centerFirst(64, 8).map(i => start + i)
  const k = start + 5
  const samples = tile(22, 35, 16)
  const same = Array.from(samples.faces.keys()).filter(i =>
    (i >> 4) < 4 && (i % 16 >> 2) === 2 && samples.faces[i] === fine.faces[k])
  console.log(fine.faces[k], same.map(i => [i % 16, i >> 4, hex(samples.rgba[i])]))
  const vote = colorVote(64)
  const colors = fine.rgba.slice()
  for (const c of [colors[k], samples.rgba[16 + 10]]) {
    colors[k] = c
    vote(colors, indices, 64, false, ({ unique, colors, scores, best }) => {
      const score = rgb => scores[Array.from(colors.slice(0, unique), hex).indexOf(rgb)]
      console.log(hex(c), hex(colors[best]), score('a37623'), score('dcd8d6'))
    })
  }
})
JS
```
