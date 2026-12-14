# 角色动作集复测记录

2026-12-14 · [迭代计划](../../PLAN.md) · [实施手册](../production-roadmap.md) · [同姿态微移对照](../pixel-over-review.md)

本次复测保持现有图集和 B2.5 默认值。新增检查针对三个判断。工作台能否按成品速度播放，一次性动作的末帧应该与谁比较，以及现有短形变分支在生产库里实际改变了多少画面。

## 1　同一段受击，两处“原速”相差 100 ms

用 Playwright 在本机启动的开发版、无头 Chrome 158 前台页面采样。选 [团子法师图集](../../assets/generated/public/library/blobgl-wizard.png) 第 6 行 `HitRecieve`。源时长 0.30 秒，24 张图全不同，工作台原速选项约 80 FPS。为测完整周期，两处均重复预览。清单仍建议单次播放。

| 输入 | 观察窗口 | 识别出的不同帧 | 相邻两次回到开头的间隔，毫秒 |
| --- | --- | ---: | --- |
| 动作库卡片，原速 | 151 次刷新，2499.9 ms | 18 | 300，300，300，300，300，300，300，300 |
| 工作台 B2.5，原速 | 151 次刷新，2499.9 ms | 24 | 400，400，400，400，400，400 |
| 同一工作台，手动 24 FPS | 220 次刷新，3649.8 ms | 24 | 1000，1000 |
| 2.75 头身远行者行走，工作台原速 | 325 次刷新，5399.8 ms | 24 | 1667，1667 |

**复核方法**　先从图集切出每格 64 × 64 的 RGBA，按字节顺序以零为初值，用 `h = (Math.imul(31, h) + byte) | 0` 计算帧标识，确认每行的 24 个标识互异。关闭固定位置、分区、差异和描边，在每个 `requestAnimationFrame` 回调匹配卡片或工作台右图的帧号。时间戳取回调参数，帧号从大到小记一次回绕，去掉两头不完整的周期，表中间隔取整。四组均无匹配失败。远行者另测暂停、下一帧、开启固定位置后导出，ZIP 的 24 张透明 PNG 与原位图集逐像素一致。

[卡片](../../src/library.js#L36)按已过时间定位，[工作台](../../src/main.js#L198)每次刷新最多前进一帧。约 60 Hz 下，0.30 秒只有约 18 次显示机会。工作台把 24 帧全部放完需要约 0.40 秒。卡片保住了时长，本次采样没有显示其中 6 个姿态。这个区别影响审片。逐帧能否读到全部姿态、原速能否准时播放、导出是否完整要分开验收。

按[清单](../../assets/generated/public/library/index.json)的 `24 / duration` 统计，100 / 563 段超过 30 FPS，其中 10 段超过 60 FPS，分别是 6 段跳跃和 4 段受击。39 段不高于 8 FPS。各组复用动作。以上为理论采样率，仅对表中样本实测了播放周期。

## 2　把单次动作接回首帧，会制造不存在的切换

解压[既有全库 ZIP](../../assets/generated/reports/pixelbake-64.zip)，逐一比对 67 张图集的文件字节、各自的 `clips.json` 和总清单。均与本地 PNG 和 [atlasSpec](../../src/atlas.js) 输出一致。按行取 alpha，在原画框逐对统计不同的格数。把第 24 帧与第 1 帧的差异和段内 23 次差异的最大值比较。

| 清单建议 | 段数 | 首尾差异严格大于段内最大值 |
| --- | ---: | ---: |
| 循环 | 247 | 2 |
| 单次 | 316 | 18 |

例如兜帽游侠 `Dodge_Left`，段内最多变化 189 格，末帧回首帧变化 1,437 格。这个动作有大幅位移。单次播放时没有这次回跳，接下一动作时须用真实接续姿态另测。107 段攻击均标为单次，本次没有一段满足上述严格不等式。该计数用于找案例，不能拿来判断动作好坏。

[编选规则](../../scripts/library/bake.js#L154)给出循环建议。[现有采样](../../src/cache.js#L39)统一取 `t / T`，[差异统计](../../src/bake.js#L96)和[片段合并](../../src/continuity.js#L89)使用环形邻接。上表为独立的原画框统计，工作台另有 B1 位移对齐，两者数值不可直接相减。首尾相连、是否采到源终点、用户是否反复预览是三个独立决定。

## 3　短形变保护的实际覆盖

按[逐段记录](../../assets/generated/reports/production.json)分组。对全部 20 段非 `clean` 动作使用 [compare](../../src/bake.js#L168) 重放，设置为库内 GLB、片段索引、统一取景、64 × 64、24 帧、无描边、`control: false`、不载入选择。逐帧对比 `b25`、`b24`、`b1` 的 RGBA，并核对图集。其余 543 段依据[未命中时的直接返回](../../src/recovery.js#L39)与[整段候选条件](../../src/bursts.js#L8)判断。

| 检测结果 | 段数 | 复核入口 | B2.5 默认相对 B1 有差异的段数 | 相对 B2.4 有差异的段数 |
| --- | ---: | --- | ---: | ---: |
| clean | 543 | 沿用原拟合 | 0 | 0 |
| isolated | 14 | 14 段均为 unavailable，普通帧可受重拟合影响 | 14 | 0 |
| sustained | 6 | 6 段均有整段候选，状态为 review | 0 | 0 |

6 段为雄鹿进食和 5 个地行怪蹲伏。另有 2 段机甲招手和这 5 段蹲伏都标为单次，检测同时命中首帧与末帧，适合查环形分段的影响。候选能否改善这些片段仍需验收。未命中仅表示当前检测器没有触发。不能推断其余动作全部稳定，也不能据此取消已经在[短形变对照](../b25-results.md)中验证的保护。

## 4　输入与复现

以下指纹和命令记录当时的目录结构。当前资产库已拆分，复测入口见[初始化与校验](../init.md)。

Node.js 24.13.0。44 项测试通过，24 / 60 帧基准、完整连续性、60 组压力设置和 80 组多次形变设置复跑通过。全库 67 个条目、563 段、13,512 帧，图集最小边距 3 px。全库微移重放逐帧匹配原图集，重算的 `sensitivity.json` 与存档逐字节相同。没有逐段做艺术盲评或测量净工时。

| 输入 | SHA-256 |
| --- | --- |
| 源码清单的组合指纹 | `dc16e9e5ff561c8d2b137454b736dc1b236c1ee0b3a5a00d5817ad1b0227241b` |
| public/library/index.json | `22cceee0bf6dc69173a3ebaa955ce5f0edc168bbfa41c4038fb428ac6bbcdc73` |
| examples/library/production.json | `ad5a7636ea6db872f3dbb81680e5db225d05a1ab3689e8af900554a329db1f13` |
| examples/library/sensitivity.json | `88e605dec6618da77d5eb3a207ac12d426ca78afc9e20b6e036fb5bd2032b582` |
| examples/library/pixelbake-64.zip | `c959242201476f398cf4c9216a3d173026dad11788997abccd5f20f78a73552d` |

上述指标属于目录拆分前的实验。本轮曾在独立目录复测扰动，结果与当时存档逐字节相同。使用当前仓库时先按[初始化说明](../init.md)重建资产库，再在包根目录执行下列命令。新图集索引补充了显示排序，ZIP 采用固定时间戳，跨版本时按实际内容比较。

```sh
git rev-parse HEAD
shasum -a 256 assets/generated/public/library/index.json assets/generated/reports/{production.json,sensitivity.json,pixelbake-64.zip}
npm run library:check
npm test
npm run test:library
npm run benchmark
npm run benchmark -- 60
npm run stress -- --full --matrix
npm run continuity -- --full
npm run bursts -- --full
```

初始化已经重放扰动试验。如需额外复测而不覆盖结果，可在独立目录运行。

```sh
(
  set -e
  out="$(mktemp -d)"
  echo "$out"
  mkdir -p "$out/reports"
  ln -s "$PWD/assets/generated/public" "$out/public"
  PIXELBAKE_OUTPUT="$out" npm run library:probe
  cmp "$out/reports/sensitivity.json" assets/generated/reports/sensitivity.json
)
```
