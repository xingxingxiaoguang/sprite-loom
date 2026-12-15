# 四向切换、飞行枢轴与整库交付

2026-12-15 · P3 · 1.4 · [主计划](../../PLAN.md) · [验收约定](../production-roadmap.md#角色工程的四次交付) · [工程与清单](../ai-workflow.md#从一个-glb-交付动作集)

**P3 通过。** 生产版本 `9b3478a`，对照 `c7fdc29`。保留同一工程内所有动作和方向共享的单位尺度、枢轴与时间表。按工程需要选择一个或四个方向。库保留已选镜头，每角色一个方向。现有求值、正交投影和 CPU 渲染足以完成这次交付，暂不扩大方向数或迁移引擎。尚未在具体游戏引擎中测试。

## 四次取景的代价

用[赤狐](../../jobs/fox.json)的 Idle、Walk，64 × 64，各 24 格。比较相同动作和时刻分别取景四次与一次共同取景。每个方向的观察点绕模型 Y 轴增加 π/2。方向名是工程给定的标签。

| 方向 | 独立取景 px/模型单位 | 独立取景原点 x, y（px） | 共同取景 px/模型单位 | 共同取景原点 x, y（px） |
| --- | ---: | --- | ---: | --- |
| 右前 | 11.097 | 33.41, 45.40 | 10.575 | 32.00, 46.36 |
| 左前 | 17.455 | 31.02, 50.94 | 10.575 | 32.00, 46.36 |
| 左后 | 11.097 | 30.59, 47.02 | 10.575 | 32.00, 46.36 |
| 右后 | 17.455 | 32.98, 56.13 | 10.575 | 32.00, 46.36 |

独立尺度最大比最小高 57.3%，纵向原点跨度 10.73 px。向相机走时投影本应缩短，单独放大会掩盖这个差异。共同取景按每个姿态求实际顶点投影，减去枢轴投影再取并集，按最长边留余量。四向在屏幕上有同一枢轴。序列化首向再推导其余偏移，避免锁定时的浮点舍入使已有复核决定失效。

[无库读回](../../tests/unit/directions.test.js)用绿色立柱、移动红块、离轴枢轴和 100 / 400 ms 两格时长。预期尺度为 `64 / (4.5 × 1.12)`。从 +Z 向 +X、−Z、−X 再回 +Z，核对红块运动正负与长度 2 的绿柱，绿柱误差小于 1 px。按实际微秒换向，整格、裁切、锁定与延长首格均通过。四个方向出现同号复核事件时，选择、撤销只改变指定方向。校验错误拒绝发布。

## 原速检查与边界

- **赤狐。** 首向能看见前足交替，第 7 格右前足较高，第 19 格左前足较高。近轴观察时前后腿有真实重叠，不能按剪影数出四只脚。以足骨高度 0.08 模型单位区分近地和抬高，投影落在非透明区的分别为 600/600 与 168/168。192 格尾尖骨投影半径 2.5 px 内均找到浅色近中性标记。遮挡时骨点本身有时落在棕色区域。这些检查可发现错格或错位，不能证明某个足面可见或完全无滑步。96 px 对照尾尖同为 192/192，未裁切像素量为 2.25 倍。保留 64 默认值。
- **[流星号](../../jobs/flight.json)。** Hover 和 Roll 共 192 格。刻意选择离轴点 `[0,0.25,1]`。固定枢轴约为 (32.00, 31.75)，尺度 7.246 px/单位。模型零点随方向落在 (27.11, 30.44)、(37.35, 30.69)、(36.89, 36.13)、(26.65, 35.88)。以零点对齐会使所选枢轴移动。翻滚中翼尖、亮边和被机身挡住的部分随方向变化。保留[此前的闪回边界](area.md#日常回归)。
- **远行者复查。** [五动作](../../jobs/character.json)保留角度、格数和时间，改用 `ids: ["a","b","c","d"]`，四向共 480 格。沿用[腕骨投影方法](revision.md#复验)，逐项代入报告的 `views[].framing`。第 17 格两腕投影距离为 0.87、4.89、1.18、4.88 px，第 18 格为 0.89、4.38、1.48、4.36 px。侧向可区分手臂，首向仍容易叠在一起。停顿能改变节奏，无法分开已投影到一起的腕部。
- **成本。** 本机 Node.js 24.13.0，macOS `/usr/bin/time -l` 单次执行 CLI，后台同时在做库重放。赤狐 2.19 s、峰值 RSS 188.81 MiB，流星号 13.90 s、192.84 MiB。两包均无警告和待定事件。192 MiB 限制分别作用于几何缓存和未压缩图集，进程还含求值和渲染内存。未计创作者返修时间。

## 谁读了真实成品

[角色工程](../../scripts/cli/project.js)和[库](../../scripts/library/bake.js)共用 [planProject](../../src/inputs/project.js)、[produce](../../src/produce.js) 与 [actionSet](../../src/delivery/action-set.js)。普通动画文件单段对照采用同一投影取景，静态转台保留旋转范围。按选定姿态紧取景的镜头直接套到额外的程序位移会触边，原[同姿态对照](../../tests/unit/library.test.js)继续按覆盖两条轨迹的范围核对。

[独立消费者](../../tests/fixtures/read-action-set.js)只用 PNG 解码和交付 JSON 还原透明整帧。改名的普通 GLB 与库引用交叉比较整格和裁切布局，赤狐全部 192 格的像素、原点、尺度和时间一致。[集成检查](../../tests/integration/directions.test.js)另用模型关节和独立投影公式核对几何。

工作台「成品预览」实测分别打开赤狐两个文件和流星号 ZIP。用 Playwright 逐动作、逐格、逐方向切换并取画布 RGBA，切向未改变当前帧。与独立读回同顺序拼接后的 SHA-256 一致。另验证 390 × 844 视口、库内赤狐卡片首帧与该卡下载的 11 动作 ZIP 回读。

| 工程 | RGBA SHA-256 |
| --- | --- |
| 赤狐 | `4607b929a98f68583fdf7a01fb8f6c24ac6c31b1f0e2806b6c8d842330112ba5` |
| 流星号 | `f7a1ebc7623a8cf93868e4210d4d7341c909a8601b59208f76d6e762743b37ae` |

## 离线重建

[同一源包](../init.md#本批离线复现标识)的 147 份输入经验证、预处理、制作、打包、逐帧重放、微移对照后发布。共 146 个模型和 2 个比例变体，879 种不同的完整动作轨道哈希。全程 660.92 s。按角色 ID 比较，148 项取景与整张图集 RGBA 摘要均与 1.3 一致。ZIP 的每段还原后另与打包前逐帧串联的摘要核对。119 段拟合覆盖不足 25%，6 段稳定结果的剪影变化大于原始结果。最少 6 张不同画面，最小留边 3 px。微移前后原始与稳定剪影差异分别为 6.62% 和 6.50%，RGBA 差异分别为 28.92% 和 24.18%。

| 类型 | 条目 | 动作 | 帧 | 失败 / 遗漏 / 触边 | 单条制作范围 s | 进程最高 RSS MiB |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| 人形 | 73 | 1209 | 29016 | 0 / 0 / 0 | 3.05–53.14 | 1173.63 |
| 亡灵 | 4 | 132 | 3168 | 0 / 0 / 0 | 29.36–33.31 | 1147.19 |
| 四足 | 12 | 140 | 3360 | 0 / 0 / 0 | 2.51–3.41 | 1173.63 |
| 地行怪 | 33 | 313 | 7512 | 0 / 0 / 0 | 1.67–5.16 | 1173.63 |
| 飞行生物 | 16 | 112 | 2688 | 0 / 0 / 0 | 1.12–3.14 | 1173.63 |
| 机甲 | 4 | 56 | 1344 | 0 / 0 / 0 | 3.03–5.50 | 1173.63 |
| 飞船 | 6 | 36 | 864 | 0 / 0 / 0 | 6.36–12.00 | 1173.63 |

时间取 `production.json` 的 `elapsedMs`，从源校验后到图集、清单和摘要完成。四个 Worker 并行，`peakRSSKiB` 是各条目结束时整个进程的历史高水位。表内按类别取最大值，不能推算单个角色独占的内存。全库独立读回 1,998 段，另做每条目一段共 148 段抽烘。未做全库四向重烘或审美盲评。

## 复验

新副本先 `npm ci`。无库可运行前四条。其余步骤需要[已初始化的库](../init.md)，重建前备好源包。

```sh
node --test tests/unit/directions.test.js
npm test
npm run build
npm run benchmark -- --full

npm run init -- --offline
npm run test:library
npm run library:check -- --render
npm run build:library
node -e 'const p=require("./assets/generated/reports/production.json"); console.log(require("node:crypto").createHash("sha256").update(p.map(r=>r.rgba).join("")).digest("hex"))'
```

本批按报告顺序拼接角色 RGBA 哈希的十六进制文本再做 SHA-256，结果为 `19c3b9c21e8a821fa79a90d181bb1acebf2393f34648f8a4c57281f6503cf0c9`。对照版本可在独立目录用 `git archive c7fdc29` 解出，使用同一源包安装并重建。制作时间与内存允许随运行环境变化。

以下命令在仓库根目录核对四次独立取景、共同取景与实际交付摘要。把结果目录下的 `game/` 两文件一起拖入工作台即可重看。

```sh
node --input-type=module <<'JS'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { runProject } from './scripts/cli/project.js'
import { readActionSet } from './tests/fixtures/read-action-set.js'
import { planProject } from './src/inputs/project.js'
import fox from './jobs/fox.json' with { type: 'json' }
const file = new Uint8Array(readFileSync('assets/generated/public/library/animals-fox.glb')).buffer
const { yaw, pitch, ids } = fox.direction
for (const [i, id] of ids.entries()) {
  const direction = { id, yaw: yaw + i * Math.PI / 2, pitch }
  const result = await planProject({ ...fox, direction }, file)
  console.log(id, result.pixelsPerUnit, result.origin)
}
mkdirSync('assets/runs', { recursive: true })
const dir = mkdtempSync('assets/runs/views-')
for (const job of ['fox','flight']) {
  const out = dir + '/' + job
  const result = await runProject('jobs/' + job + '.json', out)
  if (!result.ok) throw Error(JSON.stringify(result))
  const pack = readActionSet(out + '/game')
  const sha = createHash('sha256')
  for (const a of pack.manifest.actions)
    for (const f of a.frames)
      for (const d of pack.manifest.directions) sha.update(pack.pixels(f, d.id))
  console.log(out, result.pixelsPerUnit, result.pivot.canvas, sha.digest('hex'))
}
JS
```
