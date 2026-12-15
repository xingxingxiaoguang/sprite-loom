# 一格停顿与整套交付

2026-12-15，P3 · 1.3。生产基线 `33b675d`，实现 `c7fdc29`。沿用前一轮的 64 像素、单方向和远行者普通 GLB。先用完整重建作为对照，判断一次局部修改能否保住其他动作、复核与撤销。

## 交回了什么

用[五动作工程](../../jobs/character.json)生成待机、行走、跑步、右拳和翻滚。确认这五段的共同取景，再给右拳第 15 格加 120 ms 停顿。此处的确认与停顿用于测试编辑行为，创作者仍可改选。

| 核对项 | 读回结果 |
| --- | --- |
| 右拳 | 第 15 格源姿态在 0.634058 秒，显示从 607,639 微秒开始。停留由 43,403 增到 163,403 微秒，下一格从 771,042 微秒开始。总时长由 1,041,667 变成 1,161,667 微秒。 |
| 其他动作 | 其余四段的动作清单完全相同。五段 120 格的源时刻和解码 RGBA 逐格相同，图集文件也逐字节相同。原点约为 (28.476, 53.444)，尺度约为 21.061 px/单位。 |
| 独立播放 | 把旧目录移走，再撤销和重做。复制新 `game/` 的两个文件到空目录，移除测试 GLB，按矩形、原点和显示时间读回。旧输出路径和私有工程信息都不进入游戏包。 |
| 撤销与重做 | 撤销后的两份文件逐字节匹配锁定版和由撤销工程干净重建的结果。重做也逐字节匹配加停顿版及其干净重建。新改动会清除重做分支。 |
| 影响范围 | 预检的 `affected` 只有 main 方向 punch 的第 15 格，`recomputed` 为空。正式生成列出五个重算动作。保持完整执行，不需要手工拼接旧目录。错误、警告和待判断队列均为空。 |

[无库回归](../../tests/unit/revision.test.js)用两项同源动作模拟一次复核。第 9 格的形变只改其中一个动作。选择原样、采用候选、清除决定和撤销均按最终像素核对。只延长停留时间保留选择。两组较长形变需要一次整段决定，影响 36 格。换源、缺动作、方向或动作 ID 不符、候选签名失效、源时刻改动和第 2 格越界分别验证。即使首段完成、第二段失败，也不发布残包，保留旧成品。

## 成本与裁决

Node.js 24.13.0。`/usr/bin/time -l node scripts/cli/spriteloom.js ...` 单次墙钟时间和峰值 RSS。生成包含预检、五段烘焙、复核、图集编码和写盘。单独的改稿预检只解析和测量姿态。

| 操作 | 秒 | 峰值 MiB |
| --- | ---: | ---: |
| 首版 | 2.65 | 196.22 |
| 锁定 | 2.32 | 187.67 |
| 停顿预检 | 0.54 | 93.33 |
| 停顿交付 | 2.30 | 224.59 |
| 撤销 | 2.26 | 200.03 |
| 重做 | 2.27 | 222.56 |

继续使用全量重算。小批次一次改稿约 2.3 秒，现阶段优先保证决定有效、整组完整和本机历史可读。历史保存每次的工程文本，无旧贴图依赖。未测试大量历史、四向批次成本或引擎接入。四向、统一库生产与工作台读回进入下一轮。

## 方向验收保留的反例

右拳第 15 格在 2.75 头身下，手部靠近下颌，左右手轮廓难分。对照真实姿态，两个手腕投影约为 (35.2, 26.2) 与 (37.4, 26.5)，到第 17、18 格中心间距均约 0.9 px。可确认两手投影很近，仅凭画面难以分清每个面片由谁遮挡。下轮检查方向时同时看动作可读性，禁止用逐帧重构图来补偿。此处没有改动姿态、时钟或 P2 选色。

## 复验

```sh
node --test tests/unit/revision.test.js
node --test tests/integration/revision.test.js
```

第二项用[改名后的普通文件](../../tests/integration/revision.test.js)。手动操作见[改稿与撤销](../ai-workflow.md#改稿与撤销)。以下哈希对应 1.3 实现 `c7fdc29`。1.4 起[清单按方向记录矩形与偏移](directions.md)，请用当期独立读回测试核对。1.3 停顿版 `game/atlas.png` 的 SHA-256 为 `841695047905365bac754e142271e717b951713ae3fe96d23de42275c401d274`，`game/actions.json` 为 `411e568d0ac917a1a61f5ee8bf2d449777680abfc0a976ef0e3cf909ee7bd5ae`。

按上面工作流生成后，可从同一工程检查手腕投影。该检查只用于分析取景，交付读回测试不需要模型和求解器。

```sh
node --input-type=module - "$run/held/author" <<'JS'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { readGLB } from './src/inputs/glb.js'
import { poseSampler, canvasReference } from './src/inputs/framing.js'
const read = name => JSON.parse(readFileSync(process.argv[2] + '/' + name + '.json'))
const { source, framing, size } = read('project')
const { clipIndex, plan } = read('report').actions.find(a => a.id === 'punch')
const { scene, animations } = await readGLB(new Uint8Array(readFileSync(source)).buffer)
const sample = poseSampler(scene, animations[clipIndex])
for (const frame of [15, 17, 18]) {
  sample.seek(plan.sourceSeconds[frame - 1])
  const [r, l] = ['WristR', 'WristL'].map(name => {
    const p = scene.getObjectByName(name).getWorldPosition(new Vector3())
    return canvasReference(framing, size, p.toArray()).origin
  })
  console.log(frame, r, l, Math.hypot(r[0] - l[0], r[1] - l[1]))
}
JS
```
