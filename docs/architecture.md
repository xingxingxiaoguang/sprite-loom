# SpriteLoom 代码结构

[运行任务](ai-workflow.md) · [计划与取舍](../PLAN.md) · [稳定性证据](measurements/stability.md)

本文描述当前生产实现。角色工程、共享时间表和整套交付的设计见[下一版实施手册](production-roadmap.md)。旧接口可直接替换。

## 一条数据流

```text
scripts/cli/       JSON 任务、输入解析、定向复核
scripts/library/   素材准备、全库烘焙、扰动验证
src/workbench/     可选的浏览器预览与人工复核
          │
          ▼
src/bake.js        选择输入，采集一次，调用公共求解器
  inputs/          GLB、相机、材质、蒙皮、顶点与法线
  samples/         内置场景、可控形变和局部评分范围
          │
          ▼
src/pipeline/bake-cache.js
  motion/          刚体拟合、形变检测、共同位移估计
  render/          投影光栅化、边缘处理、描边与测量
  review.js        决定校验、样本选择、撤销与重绘
          │
          ▼
src/delivery/      成品清单、图集、序列、对照图与报告
```

运行时没有服务端进程要求。Node 读取任务和写文件，浏览器通过 Worker 调用同一入口。新增创作能力优先经命令行跑通。需要目测或持续交互时，再接入工作台。

## 数据与边界

| 接口 | 输入与输出 | 修改时注意 |
| --- | --- | --- |
| [bake](../src/bake.js) | 动作、参数和可选 GLB ArrayBuffer，返回 raw、stable、统计和可选复核缓存 | 只有输入组合处选择样例或 GLB。库内取景由调用方提供 |
| [captureGeometry](../src/inputs/cache.js) | Three.js 场景与 pose，返回固定拓扑、布局、逐帧位置和法线 | 这是求值场景的边界。布局可含纹理采样函数，完整缓存留在执行线程 |
| [bakeCache](../src/pipeline/bake-cache.js) | 几何缓存、相机和设置，返回可在 Worker 间传递的结果 | 算法不依赖 DOM、文件系统、角色名或测试夹具。微移试验只改输入几何 |
| [review](../src/pipeline/review.js) | 候选、输入指纹与事件决定，输出所选样本及最终画面 | 只有 choice 可编辑。决定先于时序掩码和评分。普通播放、导出及撤销不重新求值骨架 |
| [packageClip](../src/delivery/package.js) | 当前结果与配置，返回报告和文件字节 | 交付层不写磁盘。CLI 负责落盘。浏览器直接调用相同的图片与清单函数 |
| [jobs](../scripts/cli/jobs.js) | 批次任务或先前输出与少量决定，返回队列、错误、警告和回放路径 | 按动作依次处理，释放大数组。只保留摘要。大规模角色库重建单独用 [batch](../scripts/library/batch.js) 并行 |

[settings.js](../src/settings.js) 集中尺寸、帧数和渲染默认值。[timing.js](../src/timing.js) 集中采样时刻、名义帧率和按经过时间选帧。工作台现有播放推进逻辑单独放在 [playback.js](../src/workbench/playback.js)，高帧率时钟仍待校准。

## 可见性与选色

[光栅化](../src/pipeline/render/raster.js)在每个子样本上做深度测试，记录全局三角面序号加一，0 留给背景。序号按几何缓存的 `layouts[].faceStart` 与局部三角面序号计算。当前缓存要求拓扑和遍历顺序固定。以 `null` 代替运动拟合调用 `cacheRaster` 可以完全跳过求解器，直接从同一姿态得到原始对照。生产烘焙另读运动标签来计算差异和显示分区。

[像素归并](../src/pipeline/render/resolve.js)按四步执行。

1. 4 × 4 可见样本决定覆盖率。每个网格中的每个绘制批次独立计算可见样本数。跨批次不合并同色。票数相同时以离像素中心最近的样本决定，等距沿行列顺序。
2. 在胜出批次内取最靠近中心的可见样本，用它的面号 `face` 查运动归属 `owner` 和可选的参考分组 `regions`。这一步不读取显示色。代表面与最后贡献颜色的面可能不同。一个批次可能同时含头和躯干，不等同于语义部件。
3. 在胜出批次内，过半的精确颜色直接采用。带贴图且没有过半颜色时，仅对这些像素重做 8 × 8 深度测试。所有遮挡物都参与测试，只有原胜出批次获得颜色票。若密采样没有命中该批次，保留初次采样的结果。加密不会改变覆盖、代表面或内轮廓深度。
4. 未过半的候选按样本频数加权。每个样本为候选贡献 `max(0, 48 − RGB 最大通道差)`，分数相同时依次按精确票数、离中心的距离和行列顺序决胜。输出来自当前帧的可见颜色。没有历史颜色缓存和跨帧混色。

基础格与加密格复用投影和单帧工作区。最终样本仅多留每格一个 32 位面号，输出图集和复核 JSON 不保存子样本。原始与成品共用着色规则，独立对照只要求同姿态、镜头、光照、材质与采样位置相同时覆盖、颜色和代表面一致。补偿后的成品允许变化。见[复测](measurements/surface.md)。

## 内轮廓

开启后，[光栅化](../src/pipeline/render/raster.js)使用投影补偿后的 4 × 4 可见深度样本。折痕权重大于 0 时，额外插值胜出表面的法线。[内轮廓](../src/pipeline/render/inner.js)沿水平和垂直方向比较相邻像素间的多个子样本，扣除连续斜面的局部坡度，跳过透明间隙和孤立命中。深度差换算到同一个 64 像素参考尺度。每帧只保留两组有方向的边界权重，每个输出像素共两字节。

最终遮罩决定两端是否都可见。线色落在遮挡后侧，单个像素取最大权重，避免叠加变黑。颜色差异仅用于调低权重。运动轨迹仅用于检查邻帧是否支持当前弱线，不按运动组边界画线，也不从邻帧复制颜色。内轮廓不会修改透明度、外描边或原始对照。复核切换后使用所选姿态的边界重新合成。

## 按修改目标找入口

- **加一种输入或资产准备方式**　先看 [inputs](../src/inputs) 与 [bake.js](../src/bake.js)。角色库特有的标签、镜头偏好和循环建议放 [presets.js](../scripts/library/presets.js)，通用相机计算放 [framing.js](../src/inputs/framing.js)。
- **复用同骨架动作**　[paths.js](../scripts/library/paths.js) 将动作包的片段顺序追加到角色配方。[prepare.js](../scripts/library/prepare.js) 校验源文件并读取指定成员，[motions.js](../scripts/library/motions.js) 对齐关节名称、父子关系和局部静止变换，重映射动画数据后压缩为自包含的 GLB。CLI 和工作台直接使用同一份文件。
- **加一个算法或参数**　修改 pipeline 对应环节，启用前做默认对照。对影响成品的设置，同步检查任务解析、复核指纹、清单和回放测试。避免保留以实验版本命名的接口。
- **加一项 AI 复核依据**　优先使用现有输出与候选，向报告提供可定位的证据。测试专用窗口由样例提供，独立参考留在 [tests/fixtures](../tests/fixtures)。[区域测量](../src/pipeline/render/region.js)只读最终像素。
- **加一种导出格式**　从 [delivery](../src/delivery) 的 stable 帧编码，用文件读回检查顺序和透明度。预览叠加层只属于 [preview.js](../src/workbench/preview.js)。
- **加一个创作任务**　组合现有字段，在本机 `assets/` 下试跑。通用且不含私有路径的任务模板才放 [jobs](../jobs)。

## 回归

`npm test` 覆盖无素材运行、命令行选择与撤销、输出读回和[静态依赖边界](../tests/unit/architecture.test.js)。`npm run benchmark -- --full` 验证合成输入和循环起点。`npm run test:library` 读取本地工作库，核对真实贴图、图集和三档头身比。完整复现见 [init](init.md)。浏览器预览可通过 `npm run dev` 检查，生产操作和测试均可直接从命令行完成。
