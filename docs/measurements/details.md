# 细节被缩小时怎样保留

2026-12-15 · 基线 `98fafc0` · 实现 `48dc128` · [路线](../../PLAN.md) · [标注与重放](../ai-workflow.md#细节权重)

**保留可选工具，默认图集不变。** 自动发现小色块可以跨资产复用。决定眼睛、纽扣、亮点与碎色哪个值得占用一格，仍需结合创作任务。允许 AI 或人工给源块指定局部权重和可以让出颜色的来源。相邻帧的稳定性、候选筛选和同色复用仍有限制。本轮没有交付自动眼睛识别。

## 先区分看不到与投票落选

正装女士按库镜头重烘 Idle、Walk。每段 24 帧，时间、尺度与方向固定。64 px 时整个人物高约 46 格。眼睛与眉毛共用棕色图元，皮肤和头发往往占了同格更大面积。先核对 48 帧与库中 PNG 完全相同。下表按当帧至少有一个眼部样本计数，不代表双眼完整或肉眼必然能辨认。

| 每帧画布 | 每格基础采样 | 采到眼睛 | 眼部样本贡献原胜出色 | 加权后至少一处眼部改色 |
| --- | --- | ---: | ---: | ---: |
| 64 | 4 × 4 | 48 / 48 | 0 / 48 | 未启用 |
| 64 | 8 × 8 | 48 / 48 | 0 / 48 | 未启用 |
| 96 | 4 × 4 | 48 / 48 | 44 / 48 | 未启用 |
| 64 | 原投票与独立 8 × 8 细节样本 | 48 / 48 | 0 / 48 | 48 / 48 |

原胜出色按真实选中图元内与最终 RGB 相同的可见样本判定。只看代表三角面会把眉毛当成唯一贡献者，曾由此低估 96 px 下的眼睛。两种口径都不能从最后的深棕色反推眼睛。能提高画布尺寸时，96 px 是很有价值的简单方案。必须交付 64 px 时，单纯提高采样密度仍会丢掉少数票。

## 取舍与试验

[内容自适应缩小](https://johanneskopf.de/publications/downscaling/)根据图像内容调整采样核的位置和形状。[带用户约束的像素化](https://cragl.cs.gmu.edu/pixelate/journal.html)研究像素分配、调色板与人工选择。[特征感知像素动画](https://yongliangyang.net/docs/pixelAnim_pg16.pdf)在二维关键帧变形中联合优化多帧特征线。这里借鉴分配与约束的思路。未复现这些算法，也未把二维变形套进三维动画。

- **自动部分**用源几何连通性和未受光纹素连通性建立身份。每个姿态独立检查深度可见性与原色赢家。一个源块已经参与前景精确胜出时跳过。保留可见面积 1/8 到 2 格、分布在 3 × 3 格以内、与原色最大通道差至少 48 的候选。仅考虑承接来源总可见面积更大的位置。比较同形点时，噪点和目标会一起入选。没有把几何形状等同于语义。
- **标注部分**只在允许让出的前景格里选细节可见样本最多的一格。该格原胜出色的全部精确来源均须在允许列表内。候选的当帧样本数乘权重必须严格超过其余可见样本总数，权重 1 保留原色。使用局部实际样本选色。多个标注相邻时优先保留加权支持更高的一个，防止连成一条。已经表达的标注优先。既不增加透明覆盖，也不搬用上一帧的颜色。
- **迭代中的反例**只用 4 × 4 细节样本和单个承接块时，脸和鼻子同格同色会导致跳过。允许显式列出共同贡献者后，行走第 21 帧仍因小点取样不足而消失。随后只给这个实验通道增加独立 8 × 8 可见性检查。冻结后才打开其他动作、方向与角色。所有选择均来自源块，不绑定屏幕坐标。本轮自行选用 16 倍作跨样本对照，最终美术权重待复核。

## 留出与限制

正装女士从开发组扫描到的两项标注见[真实交付测试](../../tests/integration/details.test.js)。以下各行共享同一选择，未逐段重标。其他角色各从自己的扫描结果选一项，沿用同一权重。每次按清单独立解码图集。库镜头 10 段 240 帧扫描图与库像素相同，修改前后的清单相同，记录格以外的 RGBA 全部相同。正面为额外镜头，未计入 240 帧。

| 资产与动作 | 有改色的帧 / 24 | 观察 |
| --- | ---: | --- |
| 正装女士 Idle | 24 | 侧向只有一格，接近深色发缘，分辨率仍限制可读性 |
| 正装女士 Walk | 24 | 第 10、13–15 帧同时出现两点。第二点仍会间歇出现 |
| 正装女士 Wave | 17 | 第 10–16 帧权重不足。不能把七帧缺口解释成闭眼 |
| 正装女士 Roll | 4 | 两项标注合计 33 次未采到、8 次面积不符、2 次权重不足、1 次已有表达、4 次修改 |
| 正装女士正面 Idle | 24 | 每帧有两处修改 |
| 远行者原头身 Walk | 21 | 一次无可用格、两次权重不足 |
| 农夫 Walk | 21 | 三次权重不足 |
| 主厨 Walk | 24 | 选取上衣深色小点 |
| 赤狐 Walk | 17 | 另七帧已有精确贡献，不重复描点 |
| 星帽法师 Walking_A | 24 | 贴图区域可以复用。扫描还截去 1,326 个帧内候选和 122 个低频组 |
| 流星号 Hover | 19 | 另五帧分布过散。截去 1,963 个帧内候选和 150 个低频组 |

这些数字只说明改动范围，不能当作质量通过率。贴图候选的数量说明自动全选风险很高。相连同色区、重复 UV、遮挡后仅露出的小碎片都可能误导判断。没有测试渐变贴图的语义分割、长线修复、全库盲评或多位审核者工时。闭眼边界只用了遮挡夹具，未验证真实眨眼形变。未改库内成品，也未重建发布库。

原位看过动作、原尺寸与放大，检查桌面和窄屏复核页、点击选点、滑杆、保存与改稿。单独从页面下载的单项 32 倍试算在 Idle、Walk、Wave、Roll 分别改动 24、24、24、5 帧。它和双项 16 倍的输入不同，不能作为调大权重就更好的依据。保留 Wave 中段反例。下一步先区分同一细节的采样波动和真实退场，再决定是否需要跨帧约束。

## 复验

```sh
node --test tests/unit/details.test.js
# 已按初始化说明准备好库时
node --test tests/integration/details.test.js
mkdir -p assets/runs
run=$(mktemp -d "$PWD/assets/runs/details-XXXXXX")
npm run -s loom -- project jobs/details.json "$run/scan" > "$run/report.json"
node --input-type=module - "$run" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
const dir=process.argv[2]
const report=JSON.parse(readFileSync(dir+'/report.json'))
const rows=report.details.slice(0,2).flatMap(clip=>clip.suggestions)
const pins=['0/1/1','0/1/3'].map(key=>{
  const {pin}=rows.find(s=>s.pin.detail===key)
  return {...pin,weight:16}
})
const details={sourceHash:report.framing.sourceHash,pins}
writeFileSync(dir+'/edit.json',JSON.stringify({type:'details',details}))
const job=JSON.parse(readFileSync('jobs/details.json'))
job.actions=job.actions.slice(0,2)
for(const [name,value] of [['base',undefined],['scan','scan'],['marked',details]]){
  writeFileSync(dir+'/'+name+'.json',JSON.stringify({...job,details:value}))
}
JS
npm run -s loom -- revise "$run/scan" "$run/edit.json" "$run/marked" > "$run/result.json"
# macOS 下测量两个开发动作的完整 CLI，轮流运行三次
for i in 1 2 3; do
  for x in base scan marked; do
    /usr/bin/time -l node scripts/cli/spriteloom.js project "$run/$x.json" "$run/$x-$i" > "$run/$x-$i.json"
  done
done
```

Node.js 22.23.5。基线、扫描、重烘的中位耗时 0.75、0.96、0.94 秒，后两者为 1.28、1.25 倍。各自最高 RSS 140.55、140.13、139.28 MiB，未超过预定的 1.5 倍和增量 64 MiB。差值很小，不推断节省内存。仅测开发组。高分辨率贴图有额外连通区索引开销。

`48dc128` 的无库导出副本执行 `npm ci --offline`、`npm test` 101 项和 `npm run build` 通过。带库测试 27 项、带库构建、完整基准 140 组与 48 组起点、148 条目各抽烘一段通过。
