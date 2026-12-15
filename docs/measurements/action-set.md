# 一个普通 GLB 的双动作交付

2026-12-15 · P3 · 1.1 · [主计划](../../PLAN.md) · [验收条件](../production-roadmap.md#角色工程的四次交付) · [工程字段与播放约定](../ai-workflow.md#从一个-glb-交付动作集)

**通过，转入 1.2。** 基线 `2042a8f` 可分别取得两段成品，但调用方还得统一镜头、指定播放方式、拼出动作与图格的对应关系。先写[无库读回测试](../../tests/unit/action-set.test.js)，基线因没有工程命令而失败。`f15ecd5` 用一份工程和一次生产命令交付 `actions.json` 与 `atlas.png`。读者选择动作 ID 即可切换，不用安装 Three.js、查库、推算行列或读回制作记录。

后续的[时间表](timing.md)支持单次末姿与停顿。[1.3 改稿](revision.md)起，独立成品放在输出的 `game/` 下，`author/` 保存本机工程。以下记录保留 1.1 的测量条件。

## 先从接收方验收

[文件读回器](../../tests/fixtures/read-action-set.js)只用文件系统、路径和 PNG 解码，自己累加每格显示时长。[测试入口](../../tests/fixtures/project-run.js)在临时目录执行 CLI，库路径指向不存在的目录，再把两份成品单独复制到新的空目录。

- **无库开发样本。** 红色平面有 4 格往返和 3 格单向位移，各格 250 ms。另有一个远移 80 个单位的动作，未选中就不能干扰相机。手算投影跨度 5，留边后镜头宽 5.6，原点为 (27, 32)。红块宽 28、高 20，左边界分别为 13、23、13、3 与 13、23、33。手写全部 RGBA 和时间边界，核对相同首姿、循环回首和单次停尾。
- **反例。** 无效动作名和越界序号一起报告。拒绝重复 ID、非法格数、缺失循环意图、未知字段和已有目录。单格动作可用。另向交付器传入不完整、动作不符、触边或空白的结果，逐一核对拒绝原因。
- **真实动作留验。** [集成测试](../../tests/integration/action-set.test.js)把 2.75 头身远行者改名为普通 GLB，按[示例工程](../../jobs/action-set.json)以一个方向、每格 64 × 64、每段 24 格生产。将动作列表倒序重做，移除临时源文件。独立读回两份结果，再用保留在验收程序中的源字节和同一镜头重新烘焙作参照。三组 48 格逐字节一致，含所有透明像素。两段最小透明留边均为 3 px。清单无源路径、模型名或诊断数据。

## 哪些变化来自取景

[历史复测](pipeline-audit.md)中普通文件默认镜头造成 6.72 px 的原点纵向差异。为隔离角度与取景算法，本轮进一步固定 yaw −0.77、pitch 0.09 弧度、同一尺寸、同一取景算法和格数。只更改参与计算的动作集合。

| 取景包含 | 每模型单位的像素数 | 原点 x | 原点 y |
| --- | ---: | ---: | ---: |
| Idle | 24.152 | 28.065 | 59.914 |
| Roll | 21.620 | 28.382 | 53.255 |
| Idle 和 Roll | 21.345 | 28.429 | 53.348 |

两段分别构图时原点 y 相差 6.66 px。共同取景后，两次独立相机投影都与清单相差小于 0.00000001 px。代价是 Idle 相对单独构图缩小约 11.6%，后续扩方向需复核小特征。原点指模型空间零点。它不保证脚底始终接地，也不消除动作本身的位移。

在原位与放大图中核对待机、团身和起身。Roll 第 1 到 21 帧的 Body 节点投影 y 从 33.88 到 49.55 px，非透明像素平均行号在第 1 到 9 帧从 23.39 到 46.82。固定镜头保留了下沉。只用成品播放 Idle → Roll → Idle，待机 2,083,333 μs 后可回首，翻滚 1,666,667 μs 后单独播放停在第 24 格，切回待机从第 1 格开始。浏览器另核对 1 倍、放大、停尾、点选与步进。

## 成本与边界

Node 24.13.0，本机 `/usr/bin/time -l node scripts/cli/spriteloom.js project <工程> <新目录>`，直接读改名 GLB。复核单次 1.15 s，峰值 RSS 149.67 MiB，含启动、预检、求解与写盘。两文件合计 26,780 字节。再次生产两文件分别逐字节相同。无需手动拼接或调原点。这里只计一次交付的绝对成本，未做引擎性能比较。

仅处理单个自包含文件、一个方向、均匀取样、未裁切整格和自动成品。显示时长按累计微秒边界计算，采样区间仍为左闭右开。Roll 的末格在约 1.59722 s 采样。单次停尾属于包的播放约定，求解器的首尾邻接、显式源终点、停顿、工作台时钟和锁定构图留给 1.2。工程内持久复核与多方向分别留给 1.3、1.4。未改 P2 选色和现有库成品。

## 复验

无库运行 `node --test tests/unit/action-set.test.js`。在不含资产的 Git 导出副本上 `npm ci`、`npm test` 的 80 项和默认构建通过。带库工作区另通过 17 项集成测试、140 组规格和形变、48 组起点和两种构建。全库 148 个条目、1,998 段重新计算取景，与索引一致。每条目另抽烘一段，最小留边 3 px。本轮未重新烘焙全部 47,952 帧。

```sh
npm run -s loom -- project jobs/action-set.json
npm run -s loom -- project jobs/action-set.json assets/runs/traveler
node --test tests/integration/action-set.test.js
npm run benchmark -- --full
npm run library:check -- --render
```

用同一取景算法复算上表，再检查库的已有镜头。只读，不改资产。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import job from './jobs/action-set.json' with { type: 'json' }
import { glbBytes } from './scripts/cli/sources.js'
import { styles } from './scripts/library/presets.js'
import { library } from './scripts/library/paths.js'
import { planProject } from './src/inputs/project.js'
import { readGLB } from './src/inputs/glb.js'
import { frameAnimations } from './src/inputs/framing.js'
const file = glbBytes('jobs/' + job.source)
for (const actions of [[job.actions[0]], [job.actions[1]], job.actions]) {
  const p = await planProject({ ...job, actions }, file)
  console.log(actions.map(a => a.id), p.pixelsPerUnit, p.origin)
}
const entries = JSON.parse(readFileSync(library + 'index.json'))
let clips = 0
for (const e of entries) {
  const { scene, animations } = await readGLB(glbBytes(library + e.id + '.glb'))
  const picks = animations.map(clip => ({ clip, frames: 24 }))
  const { framing } = frameAnimations(scene, styles[e.kind], picks)
  assert.deepEqual(JSON.parse(JSON.stringify(framing)), e.framing, e.id)
  clips += picks.length
}
console.log(entries.length, clips)
JS
```
