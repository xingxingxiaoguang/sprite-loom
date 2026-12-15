# SpriteLoom · 像素织机

[AI 创作流程](docs/ai-workflow.md) · [代码结构](docs/architecture.md) · [资产库初始化](docs/init.md) · [迭代计划](PLAN.md)

用 Three.js 在本地把三维动作烘焙成像素动画。**默认用 JSON 任务和命令行完成选材、烘焙、复核和交付。** AI 可以直接读取结构化结果、查看少量关键图页、提交选择并重放。工作台用于人工预览和复核。

**接手开发**先看[当前进度](PLAN.md#当前进度)，按[迭代节奏](PLAN.md#迭代节奏)推进。到[裁决节点](PLAN.md#路线与裁决节点)再决定继续、撤回或改序。各项验收详见[实施手册](docs/production-roadmap.md)。无本机资产也能运行核心测试。

## 首次运行

使用 Node.js 22.12+，在本目录执行。内置示例不依赖外部角色库。

```sh
npm ci
npm run -s loom -- help
npm run -s loom -- bake jobs/demo.json assets/runs/first
```

先看命令返回的 `errors`、`warnings` 和 `queue`。在 `assets/runs/first/` 下查看 `report.json`。每个成功动作都有透明图集、序列 ZIP、设置和原始画面对照。需要复核的图页路径已列在队列。输出目录必须是新目录，留存原始决定供回放。

例如，查看 `expression/event-02-01.png` 后，可以只为小芽的第二段表情选择候选。

```sh
npm run -s loom -- decide assets/runs/first assets/runs/selected expression:2=candidate
```

| 创作任务 | 命令或入口 |
| --- | --- |
| 查样例、角色或动作 | `npm run -s loom -- list 行走` |
| 查自有模型的动作名和时长 | `npm run -s loom -- inspect path/to/character.glb` |
| 将一个普通 GLB 的待机和翻滚做成可切换的动作集 | 照[双动作样例](jobs/action-set.json)填写文件路径与动作，见[动作集预检与交付](docs/ai-workflow.md#从一个-glb-交付动作集) |
| 先定角色在游戏里多高，再为整套动作留出空间 | 用[原生尺寸样例](jobs/native-size.json)预检每段的投影宽高，见[画幅与像素密度](docs/ai-workflow.md#画幅与像素密度) |
| 从四个方向交付同一动作 | 初始化后用[赤狐](jobs/fox.json)或[流星号](jobs/flight.json)，在工作台「成品预览」里直接换向 |
| 确认构图、修改出拳停顿、撤销与重做 | [五动作工程](jobs/character.json)和[整套改稿命令](docs/ai-workflow.md#改稿与撤销) |
| 给缩小后消失的可见细节增加权重 | 初始化后用[扫描工程](jobs/details.json)，打开输出中的 `author/details.html` 选点试算，见[人工与 AI 标注](docs/ai-workflow.md#细节权重) |
| 试跑三档头身比的行走 | 初始化后执行 `npm run -s loom -- bake jobs/walk.json assets/runs/walk` |
| 试跑抛竿、潜行、搬运、游泳和飞行 | 初始化后执行 `npm run -s loom -- bake jobs/expanded.json assets/runs/expanded-demo` |
| 追踪流星号的局部闪回 | 初始化后执行 `npm run -s loom -- trace jobs/trace.json`，参见[追踪实测](docs/measurements/trace.md) |
| 看清一个像素为什么变色 | 初始化后执行 `npm run -s loom -- trace jobs/votes.json`，对照[选色实测](docs/measurements/votes.md)中的接缝、转光、遮挡和金色面板 |
| 查看同一种成品色来自哪些原始纹素色 | 初始化后执行 `npm run -s loom -- trace jobs/palette-trace.json`，查看[法师暗部的混合来源](docs/measurements/palette-sources.md)。当前只提供诊断 |
| 确认一次划定的贴图区在角色运动后属于哪个色组 | 初始化后执行 `npm run -s loom -- trace jobs/group-trace.json`。按[分组说明](docs/ai-workflow.md#按贴图区域复核色组)区分同组多色、跨组冲突与未指派位置 |
| 查看流星号等六艘飞船的悬停选色 | 初始化后执行 `npm run -s loom -- bake jobs/hover.json assets/runs/hover` |
| 对比同一段骑士跑步的内轮廓 | 初始化后执行 `npm run -s loom -- bake jobs/inner-outline.json assets/runs/ink-demo` |
| 选择、撤销、从标准输入批量运行 | [任务协议与复核示例](docs/ai-workflow.md) |
| 读代码或扩展算法 | [数据流与修改入口](docs/architecture.md) |

内置样例和本地 GLB 导入可以直接使用。角色库可选。将单独保存的离线源包放在 `assets/spriteloom-sources.zip`，运行 `npm run init -- --offline`。也可以用 `npm run init` 尝试在线补齐素材。源文件、生成物和个人样例留在 `assets/`，不提交 Git。详见[初始化与校验](docs/init.md)。

[当前角色动作库](docs/library.md)含 146 个模型、2 个额外比例变体和 1,998 段动作。可用 `npm run -s loom -- list 钓鱼` 查询支持的角色。

## 动作集交付

同一个 GLB 中的动作可以共用镜头、尺度与原点。[示例工程](jobs/action-set.json)直接读取初始化后的远行者文件。自有 GLB 可改用自己的文件路径和动作名，无需安装库。第一条命令预检，第二条将成品写入新目录。

```sh
npm run -s loom -- project jobs/action-set.json
npm run -s loom -- project jobs/action-set.json assets/runs/traveler
```

只需交付 `game/` 中的 `actions.json` 和 `atlas.png`。本机 `author/` 保存工程、历史与复核证据。从清单取动作、帧和方向，按矩形取图、还原透明边距，再以枢轴定位。待机循环，翻滚播完停尾。角色实际位移保留在画面中。

已初始化的角色库可以直接生成四方向成品。

```sh
npm run -s loom -- project jobs/fox.json assets/runs/fox
npm run -s loom -- project jobs/flight.json assets/runs/flight
```

把同一 `game/` 的两个文件一起拖入工作台，或从「成品预览」打开。点击方向保持当前帧，点击「枢轴」检查落点。见[清单与坐标](docs/ai-workflow.md#从一个-glb-交付动作集)和[四向验收](docs/measurements/directions.md)。旧版动作集请从工程重新生成，旧库需[重新初始化](docs/init.md#本批离线复现标识)。

[跑步、出拳、待机](jobs/transitions.json)演示如何取到单次动作的末姿。可锁定取景，按动作指定源时刻与每格停留时间。工作台按累计时间播放，临时帧率与重复观看只影响预览，详见[时间与切换实测](docs/measurements/timing.md)。

用 `revise` 从上次输出改一处选择，得到包含全部动作的新目录。可先省略新目录预检影响范围。只改停顿时保留源姿态和像素，换源或改变候选后需重新确认。[五动作验收](docs/measurements/revision.md)覆盖独立读回和失败时保留旧成品。

## 可选的工作台

运行 `npm run dev` 后打开[工作台](http://127.0.0.1:5173/)或[角色动作库](http://127.0.0.1:5173/#library)。左侧看原始渲染，右侧看稳定成品。选择和 CLI 互通。

| 工具 | 操作 | 影响范围 |
| --- | --- | --- |
| 成品预览 | 打开单角色 ZIP 或同时选择 `actions.json` 与 `atlas.png` | 可切动作、上下键换向、左右键逐格、切底色和查看枢轴 |
| 角色动作库 | 按动作、造型或主题挑选角色，切换片段。同一角色共用取景 | 卡片下载该角色整套预烘焙图集。工作台调整只影响当前动作 |
| 稳定渲染 | 选择帧数、尺寸、形变保护、边缘稳定、内轮廓和外描边 | 两侧共用画幅、采样时刻与外描边。内轮廓只写入成品 |
| 画面对照 | 固定位置、差异高亮、运动分区、切换底色、逐帧查看 | 只改变预览。按空格暂停，用方向键翻帧 |
| 形变复核 | 有可用候选时定位形变，左侧预览另一种选择，再决定是否采用 | 片段独立选择，或整段共用一次选择。点「自动」撤销 |
| 导出成品 | 透明单帧 PNG、精灵图集或 PNG 序列 ZIP | 始终取右侧成品的原始位置。ZIP 含 settings.json，有复核时另附 review.json |

先看小芽机器人的行走，观察眼睛和手脚。关掉「固定位置」检查真实位移。切到「双段复核」，定位第 15–17 帧，点「左侧预览」查看候选。点「用候选」更新成品，点「自动」撤销。切到「多段形变」体验整段决定。蘑菇的「挤压弹跳」展示了只有正常帧适合重新拟合的情况。

### 稳定渲染参数

- **表面选色**自动生效。先确定可见几何归属，再选颜色。缩小的纹理在单一光照档内按可见面积计票。遇到混合光照则保留原有的采样规则，保护短暂转光。左右两侧共用这套规则。对窄亮边、眼睛和小装饰建议用原尺寸检查。[实测与边界](docs/measurements/area.md)
- **形变保护**默认开启。平时从全段顶点轨迹拟合运动组。检测到短形变时，用正常帧估计共同运动，在实际姿态上修正投影。关闭后只做全帧拟合，可用于检查保护是否干扰原动作。
- **边缘稳定**默认 0%。按运动轨迹减少边界像素反复显隐。调高后检查细线、表情和快速动作，过强会损失局部变化。只有循环动作连接首尾。
- **外描边**默认关闭。最终前景外侧加一格深色描边，两侧同步，便于同风格比较。
- **内轮廓**默认关闭。工作台打开时从 55% 局部压暗开始。可切换自定义线色，点击色块或输入 `#RRGGBB`。成品在遮挡的后侧加一格线，保留透明度和前景宽度。预烘焙的库内图集保持原样，使用右上角「导出成品」保存当前设置下的单帧、图集或序列。
- **轮廓细节**中「遮挡边界」按深度识别同色手臂经过衣服等情况。「几何折痕」按法线变化补线，低多边形模型出现碎线时可先调到 0。「自适应对比度」会减淡本来就清晰的边界。贴图上画出的同平面分区没有几何变化时不会自动描线。

### 人工复核与文件互通

点「导出复核包」，查看图页和说明。上排保留原样，下排采用候选。每页包括相邻帧，橙色标出检出的形变。包中图片展示角色外观，包内不含源模型。工作台不会自动上传文件或调用在线模型。

| review.json 中的 scope | 怎样判断 |
| --- | --- |
| `segment` | 每个事件对应一段连续形变。分段检查进出动作、表情和遮挡。对照图保留其他片段当前的决定 |
| `clip` | 所有普通帧的拟合也可能变化。检查整组图页和实际相邻帧，片段列表仅供定位，修改一次 `events[0].choice` |

可以把这段要求连同复核包交给 AI。

> 保留真实压缩、落脚和配件摆动。先看待复核片段，比较轮廓、眼睛宽度、细线和遮挡。说明采用或保留的依据。只改 events 中的 choice，采用候选填 candidate，保留原样填 base，证据不足填 auto。另存 JSON。

在匹配的输入与设置下点「载入决定」。切换设置后回到原输入可恢复页面内暂存的决定。「恢复默认设置」会清除暂存。刷新后从 ZIP 提取 JSON 重放。只支持当前的 `spriteloom.review`，旧决定需重新判断。

## 开发与验证

- 动作集使用 [planProject](src/inputs/project.js) 预检和 [produce](src/produce.js) 交付。工作台按[成品清单](src/delivery/reader.js)播放。
- [bake](src/bake.js) 是单段烘焙入口。传入 `{model, action, frames, size, protect, edgeStrength, outline}`，可选[内轮廓参数](docs/ai-workflow.md)。GLB 另传 `file`（ArrayBuffer）、`clipIndex` 和可选的 `framing`。用 `raw.frames` 读取对照，`stable.frames` 读取成品。工作台、批量烘焙和微移试验共用同一套求解。参数默认值见 [settings.js](src/settings.js)。
- [运动分组](src/pipeline/motion/rigid.js)与[形变保护](src/pipeline/motion/recovery.js)读取顶点缓存。[复核](src/pipeline/review.js)在边缘处理前应用决定。[像素输出](src/pipeline/render/output.js)重新计算完整的差异图与指标。可传入 `options.review` 重放，或在已烘焙的结果上调用 `applyReview(result, recipe)`。检测帧号从 0 开始，复核和导出帧号从 1 开始。
- 普通输入显示补偿整像素位移后的相邻剪影变化，循环计入首尾，排除描边。小芽的形变样例用已知躯干位移对齐面罩，统计 RGBA 变化。正常帧均值只统计两端都无注入形变的切换。两种指标都可能包含真实动作。详见[稳定性实测](docs/measurements/stability.md)。
- `npm run benchmark` 查看画面指标、耗时和几何缓存。可选 `-- --frames 60` 或 `-- --edge 60`。用 `npm run benchmark -- --full` 验证默认参数的尺寸、帧数和不同循环起点。真实模型验证见[角色库制作记录](docs/library.md)。
- `npm run build` 只构建工作台。`npm run build:library` 附带已初始化的角色库。

## 适用边界

固定拓扑、正交镜头。最多拟合 64 个刚性区域，最多尝试 160 个有效三角形假设。未归组顶点保留原始投影。小表情可能被全局检测稀释。整像素步进、真实旋转、遮挡和色阶变化仍需肉眼检查。屏幕刷新率低于动作帧率时，原速观看会跳过部分画面。逐帧与导出保留所有姿态。

支持自包含 GLB、普通网格、常规蒙皮、形态键、多动作及内嵌 8 位 PNG 基础色。未还原透明材质、实例、压缩网格和场景灯光。单文件上限 24 MB、12 万三角面，顶点缓存上限 192 MiB。动作集按所选姿态预检取景，两次采样之间的极短动作仍可能漏采。
