# 缩小纹理时保留各色的可见面积

2026-12-15 · P2 已收束 · [主计划](../../PLAN.md) · [上轮混色反例](footprint.md) · [选色实现](../../src/pipeline/render/resolve.js) · [日常回归](#日常回归)

**保留单一光照档内的离散面积投票。** 流星号循环接缝的白色闪点消失，面板金色和第 4 帧转光仍在。六段悬停的强闪回候选减少 31.8%，另六段翻滚减少 3.9%。代价为九段烘焙耗时增至 1.69 倍。仍有新闪点，两段翻滚的候选增加。该结果支持有限范围的当帧改进，无法证明所有闪烁都是采样误差。

## 什么条件下可以增加采样

基础采样即使全票一致也可能看错。用[真实 UV 条纹夹具](../../tests/unit/surface.test.js)让一像素横跨 16 个纹素，白条只占四分之一。每次位移 1/16 像素，4 × 4 格命中白色的票数依次是 16、0、0、0。16 × 16 每次都有 192 黑、64 白，始终选黑。插入一帧真正的亮色仍能显示。另测了 UV 变换、相邻纹理岛、遮挡、无命中回退和一帧内多种密度。

方法借鉴了 [Kass 与 Solomon 的局部直方图滤波](https://graphics.pixar.com/library/SmoothedHistogramsA/paper.pdf)对主色峰的选择。[GDAL 众数重采样](https://gdal.org/en/stable/programs/gdal_options/warp_resampling.html)提供了按采样频次选值的工程参照。[Pharr 等对着色后过滤的研究](https://research.nvidia.com/labs/rtr/publication/pharr2024stochtex/)提示要区分先过滤纹理与先计算着色。这里沿用已有光栅器、分档光照和近色核，在确定性网格上保留各个着色样本，不引入随机数或跨帧缓存。

- **P0** `81633b7` 用 4 × 4 决定遮罩、运动归属和胜出绘制批次。带贴图且精确颜色未过半时才加密至 8 × 8。
- **C** `ee444f7` 若该批次任一可见面的基础格沿屏幕任一轴跨越至少两个纹素，直接重测 16 × 16，即使原颜色过半也要测。所有遮挡物参与深度测试，仅原批次的可见样本每点投一票。颜色支持按 `max(0, 48 − RGB 最大通道差)` 累加，只选本帧命中过的颜色。样本比例估计可见面积，未命中时回到基础轮。
- **D** `bb1271f` 在 C 上只增加一个限制。基础格中该批次可见样本处在同一光照档时才允许面积投票。多档沿用 P0。细格仍各自计算受光。规则只读当前格的几何和材质，所有输入走同一条路径。详见[分工与取舍](../architecture.md)和[追踪字段](../ai-workflow.md#追踪实际表面点)。

### 为什么否决 C

C 让六段悬停从 236 降到 137，消失 185 处，新增 86 处。上轮丢掉的金色保住了，但流星号第 4 帧 (25, 22) 的短暂转光也消失了。保持第 4 帧姿态、投影、材质、深度不变，单独换用第 3 帧法线，观察同一格的颜色。

| 选色 | 第 4 帧原法线 | 换上第 3 帧法线 |
| --- | --- | --- |
| P0 与 D | #a87924 | #a68f76 |
| C | #a68f76 | #a68f76 |

[法线替换测试](../../tests/integration/trace.test.js)证明这一格的变化对真实光照有响应。再按三角面和光照档分组，固定 8 × 8 每组的总票数，组内改用 16 × 16 颜色频率分摊这些票，缺组沿用原票。这样仍选灰色 #a68f76，得分 860.8，金色 #a87924 为 767.1。反向交换则留住金色。仅保留各面和各档的面积还不够。该格的基础样本跨第 2、3 档，接缝格只有一档。据此只追加一次分组试验，冻结 D 后才做留出和扩展验证。单档也可能漏掉更小的光照边界。

## 看图集中的实际位置

采用[九段任务](../../jobs/footprint.json)，库内取景、原速、64 × 64、24 帧。以下均为流星号 Hover，时长 2.88 秒。帧从 1 开始，画布坐标从左上角 (0, 0) 开始。

| 部位 | 帧与位置 | P0 | D |
| --- | --- | --- | --- |
| 循环接缝 | 24、1、2 帧 (20, 22) | #dfd8d4 → #4c4440 → #dfd8d4 | 三帧均为 #4c4440 |
| 左邻格 | 24、1、2 帧 (19, 22) | #4c4440 → #4c4440 → #dfd8d4 | #4c4440 → #8d8b89 → #4c4440 |
| 面板 | 15、16、17 帧 (22, 35)、(22, 35)、(22, 36) | #bc892b → #ac7d2b → #a37623 | 三帧均保留原色 |
| 遮挡 | 第 20 帧 (41, 36) | #7d7775 | 同色，下一帧被挡，不借色 |

接缝格分别用 32 × 32、64 × 64 复算均选深色。原位固定面与光照档后，每帧 16 组纹理偏移均未再触发强色差。包括左邻格在内，两格最大通道跨度从 148 降到 73。六段新增 48 处里，3 处落在同帧消失位置的八邻域内。只看原格会高估收益。

## 整段与留出

[比较脚本](../../tests/footprint.js)先核对真实交付图集的来源、取景、布局和透明度。单刚体仅抵消求解器原有的整像素平移。连续三帧都可见，前后最大通道差不超过 8，中间与两侧分别相差至少 48，记为一个候选。仅循环动作跨首尾。转光、旋转和遮挡也能入选。表中的消失和新增按动作、帧、坐标精确匹配。

| 飞船 | Hover P0 → D | 消失 / 新增 | Roll P0 → D | 消失 / 新增 |
| --- | ---: | ---: | ---: | ---: |
| Striker | 39 → 25 | 26 / 12 | 111 → 95 | 18 / 2 |
| Challenger | 49 → 28 | 26 / 5 | 59 → 63 | 6 / 10 |
| Zenith | 38 → 28 | 15 / 5 | 81 → 75 | 14 / 8 |
| Bob | 20 → 15 | 9 / 4 | 46 → 40 | 9 / 3 |
| Pancake | 46 → 38 | 18 / 10 | 207 → 206 | 10 / 9 |
| Dispatcher | 44 → 27 | 29 / 12 | 108 → 109 | 9 / 10 |
| 合计 | 236 → 161 | 123 / 48 | 612 → 588 | 66 / 42 |

开放组的六段悬停共 66,942 个前景格次，35,825 个请求 16 × 16，12,194 个改色，409 个最大通道差至少 48。同步原速复查了舱盖、薄边、金色、转光和遮挡。法师 Running_A 双眼仍可辨，16,820 个前景格次里 1,277 个改色，强色差 1 个。人偶 Sitting_Idle_Loop 和远行者 HitRecieve 逐格不变。形变角色的屏幕坐标统计单列。

[预留的兔子 Duck 与兽人 Dance](../../jobs/area-holdout.json)均逐格不变，也都没有触发 16 × 16。它们只能检验未触发时的兼容性。为确认新路径确实执行，另用[冻结后的八段](../../jobs/area-motion.json)。六段 Roll 有 35,945 个前景格次触发，和悬停共用模型，无法当成六份独立新素材。兜帽游侠 Jump_Full_Short 和亡灵法师 Cheer 分别触发 4,821、3,377 个，强色差 2、5 个，各保留 24 张不同画面。没有针对新增位置继续调参。

### 同一位置换两种更密的网格

只复查消失和新增的三帧位置，保持原有整像素位移和每帧的绘制批次，分别用 32 × 32、64 × 64 重测深度和颜色。此处使用图集的坐标，P1 的表面点回投另算。两张密网格共用同一着色和计票规则，仍可能有共同误差。

| 差集 | 两者均未重现 | 两者均重现 | 只有一种重现 | 缺样本 |
| --- | ---: | ---: | ---: | ---: |
| Hover 消失 | 115 | 3 | 5 | 0 |
| Hover 新增 | 34 | 10 | 4 | 0 |
| Roll 消失 | 58 | 5 | 3 | 0 |
| Roll 新增 | 10 | 26 | 6 | 0 |

悬停的大部分消失位置与更密采样一致。新增位置中 34 处也未在更密采样重现，说明 16 × 16 仍有采样风险。翻滚新增的 42 处里有 26 处在两套密网格重现，不能一律压掉。若再研究，优先用实际新增位置区分采样、遮挡和受光，并保护第 4 帧反例。

## 成本与发布验收

- 同机 macOS、Node.js 24.13.0，九段整批用 `/usr/bin/time -l node <版本目录>/scripts/cli/spriteloom.js bake jobs/footprint.json <新目录>` 交替三次。P0 为 5.85、5.81、5.88 秒，D 为 9.89、9.92、9.88 秒。各版三批 PNG 逐字节一致。中位数比 1.69，最高 RSS 由 293,978,112 增到 300,711,936 字节，增加 6.42 MiB，满足 2 倍和 64 MiB 的上限。无需逐段配置。没有比较其他引擎性能、创作者返修工时或做全库盲评。
- 19 段 CLI 均成功，无错误、警告和待决定项。加微移前后，两版的原始与对齐结果分别对比，覆盖、几何代表面、运动归属的哈希一致。九段人为微移的强色差 6,669 → 6,645，透明变化均为 5,976。它们衡量同一姿态的敏感度。
- [离线重建、重放和打包](../init.md)完成。[全库对比](../../tests/compare-library.js)核对 148 条目、1,998 段、47,952 帧，索引、透明度、动作检测及复核记录相同。14 个条目中的 324 段有颜色变化，涉及 24,562,345 个前景格次中的 250,522 个，强色差 3,424 个。微移下稳定图集的 RGBA 差异从 24.19% 降至 24.18%。
- 6 段的不同画面数有变化，4 段增加一张，2 段减少一张。逐对核对只有一个像素相差 1 或 2 级。减少的是骷髅战士 Hammering 第 12、24 帧 (22, 19)，以及 Pancake Bank 第 16、22 帧 (37, 33)。未见明显动作冻结。
- 无库导出副本安装依赖，77 项测试和默认构建通过。带库 15 项、140 组规格与形变、48 组起点、每条目各一段重烘和带库构建通过。`jobs/trace.json` 的流星号现为 25 处。历史测量须使用当时提交。

## 日常回归

收尾以 `390edb4` 为基线，保留 D 的生产实现。已有当前库时执行 `npm run test:library`。只看两组飞船和四处局部，可运行以下命令。

```sh
node --test --test-name-pattern='ship (Hover|Roll)' tests/integration/surface.test.js
npm run -s loom -- trace jobs/votes.json
```

[带库回归](../../tests/integration/surface.test.js)按原取景重烘六艘飞船的悬停和翻滚，逐像素核对图集中的 12 行、288 帧。每段分别核对强闪回与单帧显隐，悬停合计 161、104，翻滚合计 588、4,532。后者包含大量转动造成的轮廓变化。计数向任一方向变化都提示复核，先看实际增减位置再决定是否更新基线。流星号还单独核对接缝两格的最大通道跨度和连续三帧的金色。[追踪测试](../../tests/integration/trace.test.js)保留转光和遮挡的区别。

**如何识别旧库。** P0 与 D 的索引完全相同，各自都能通过不带 `--render` 的 `library:check`。原悬停测试在 P0 库上仍能通过，因为它只检查现场烘焙的结果。新版回归已用 P0 库做过[负对照](#复验)，能检出两组图集的差异。

**保留的反例。** 除了接缝左邻格，两段翻滚各取一处新增候选。挑战者号第 4 帧 (34, 29) 只有一种密网格重现，信使号第 23 帧 (15, 25) 两种都重现。下节的 `bb1271f/area-motion.json` 中可按动作 ID、帧号和坐标查 `added` 与 `probe.reference`。这些证据仍不足以区分所有真实变化和采样误差。保留原图，不继续调阈值。

## 复验

无库运行 `node --test tests/unit/surface.test.js tests/unit/trace.test.js`。有库按[初始化说明](../init.md)准备依赖和素材，从含上述三个提交的仓库根目录执行。只写入忽略目录。下面按任务输出刚体候选总数、全任务微移强色差、透明变化、逐段触发数。差集一行依次为总数和均未重现、均重现、单组重现、缺样本。

```sh
mkdir -p assets/runs
r=$(mktemp -d assets/runs/area-replay-XXXXXX)
echo "$r"
for rev in 81633b7 ee444f7 bb1271f; do
  mkdir -p "$r/$rev/tests/integration"
  git archive "$rev" src scripts package.json | tar -xf - -C "$r/$rev"
  cp tests/footprint.js "$r/$rev/tests/"
  cp tests/integration/trace.test.js "$r/$rev/tests/integration/"
  for job in footprint area-holdout area-motion; do
    if [ "$rev" = ee444f7 ] && [ "$job" != footprint ]; then continue; fi
    out="$r/$rev/$job"
    node "$r/$rev/scripts/cli/spriteloom.js" bake "jobs/$job.json" "$out" > "$out.log"
    node "$r/$rev/tests/footprint.js" "$r/81633b7/$job" "$out" --probe > "$out.json"
  done
done
node - "$r" <<'JS'
const assert = require('node:assert/strict')
const load = (rev, job) => require('./' + process.argv[2] + '/' + rev + '/' + job + '.json')
for (const job of ['footprint', 'area-holdout', 'area-motion']) {
  const geometry = rows => rows.map(r => r.probe.geometry)
  const baseline = geometry(load('81633b7', job))
  for (const rev of ['81633b7', 'ee444f7', 'bb1271f']) {
    if (rev === 'ee444f7' && job !== 'footprint') continue
    const rows = load(rev, job)
    assert.deepEqual(geometry(rows), baseline)
    const ships = rows.filter(r => r.rigid)
    const sum = (set, fn) => set.reduce((s, r) => s + fn(r), 0)
    console.log(job, rev, sum(ships, r => r.flashes[1]), sum(rows, r => r.probe.strong),
      sum(rows, r => r.probe.alpha), rows.map(r => r.probe.areaPixels))
    for (const field of ['removed', 'added']) {
      const values = ships.flatMap(r => r[field].map(k => r.probe.reference[k]))
      console.log(field, values.length, ['neither','both','split','miss'].map(k => values.filter(v => v === k).length))
    }
  }
}
JS
```

在同一终端逐行执行法线替换。C 的失败是预期反例。逐格查看候选用 `npm run -s loom -- trace jobs/votes.json`。上一步的各份 JSON 含全部增减坐标和参照结果。

```sh
node --test --test-name-pattern='changing only the normals' "$r/81633b7/tests/integration/trace.test.js"
node --test --test-name-pattern='changing only the normals' "$r/bb1271f/tests/integration/trace.test.js"
node --test --test-name-pattern='changing only the normals' "$r/ee444f7/tests/integration/trace.test.js"
```

整库比较可直接指定已有的两份 generated 目录。若缺 P0 成品，下列命令使用[同一离线源包](../init.md#本批离线复现标识)在临时目录重建 P0，当前工作区须已有 D 的完整库。

```sh
src="$PWD/assets/spriteloom-sources.zip"
p0=$(mktemp -d assets/runs/library-replay-XXXXXX)
git archive 81633b7 | tar -xf - -C "$p0"
(cd "$p0" && npm ci && npm run init -- --from "$src")
node tests/compare-library.js "$p0/assets/generated" assets/generated > "$p0/comparison.json"
```

用刚生成的 P0 目录运行以下负对照，两组测试均应报告流星号第 1 帧 (19, 22) 与图集不一致。命令只在当前进程切换库目录。

```sh
SPRITELOOM_OUTPUT="$p0/assets/generated" node --test --test-name-pattern='ship (Hover|Roll)' tests/integration/surface.test.js
```
