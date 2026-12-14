# SpriteLoom 代码结构

[运行任务](ai-workflow.md) · [计划与取舍](../PLAN.md) · [稳定性证据](measurements/stability.md)

本文描述 `13652aa` 的现行实现。角色工程、共享时间表、独立原始对照与整套交付的设计及删除清单见[下一版实施手册](production-roadmap.md)。旧接口可直接替换。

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

## 按修改目标找入口

- **加一种输入或资产准备方式**　先看 [inputs](../src/inputs) 与 [bake.js](../src/bake.js)。角色库特有的标签、镜头偏好和循环建议放 [presets.js](../scripts/library/presets.js)，通用相机计算放 [framing.js](../src/inputs/framing.js)。
- **加一个算法或参数**　修改 pipeline 对应环节，启用前做默认对照。对影响成品的设置，同步检查任务解析、复核指纹、清单和回放测试。避免保留以实验版本命名的接口。
- **加一项 AI 复核依据**　优先使用现有输出与候选，向报告提供可定位的证据。测试专用窗口由样例提供，独立参考留在 [tests/fixtures](../tests/fixtures)。[区域测量](../src/pipeline/render/region.js)只读最终像素。
- **加一种导出格式**　从 [delivery](../src/delivery) 的 stable 帧编码，用文件读回检查顺序和透明度。预览叠加层只属于 [preview.js](../src/workbench/preview.js)。
- **加一个创作任务**　组合现有字段，在本机 `assets/` 下试跑。通用且不含私有路径的任务模板才放 [jobs](../jobs)。

## 回归

`npm test` 覆盖无素材运行、命令行选择与撤销、输出读回和[静态依赖边界](../tests/unit/architecture.test.js)。`npm run benchmark -- --full` 验证合成输入和循环起点。`npm run test:library` 读取本地工作库，核对真实贴图、图集和三档头身比。完整复现见 [init](init.md)。浏览器预览可通过 `npm run dev` 检查，生产操作和测试均可直接从命令行完成。
