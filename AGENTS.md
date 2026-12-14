## SpriteLoom 续接

路线决策、管线开发或验收先读 [PLAN.md](PLAN.md) 的「当前进度」和「执行规则」，再按任务查当前步骤资料。完成阶段、改变方向或中断时，把证据和下一步写回主计划。恢复上下文本身不启动开发。

## AI 生产入口

优先走文件任务和 CLI。新副本先执行 `npm ci`。不需要为烘焙启动 Vite。详细约定见 [AI 工作流](docs/ai-workflow.md)，模块位置见 [代码结构](docs/architecture.md)。

1. 用 `npm run -s loom -- help`、`list <关键词>`、`inspect <文件.glb>` 查询可用输入。按需读清单，避免直接展开整库。
2. 从 [小样](jobs/demo.json) 或 [库内动作](jobs/walk.json) 出发，执行 `npm run -s loom -- bake <任务.json> <新目录>`。临时任务也可由标准输入传入，用 `-` 代替任务文件。
3. 先查返回的 errors、warnings、queue。核对目标动作、对照图和事件图页。真实动作和表情应保留，数值下降不能单独决定取舍。
4. 用 `npm run -s loom -- decide <原目录> <新目录> <id>:<事件号>=candidate` 定向重烘。base 保留原样，auto 恢复自动。事件号从 1 开始。保留不确定性，不凭空替用户定稿。核对输出后提供成品或证据链接。

## 开发边界

- 工作台承担预览与人工复核。新生产能力先通过共享管线和可测试的 CLI 提供。保留有效机制，跳过历史格式兼容。
- Git 跟踪代码、测试、可复用的文本任务与配方、依赖锁及文档。素材、复核文件、个人任务和输出留在 `assets/`。资产库重建见 [初始化说明](docs/init.md)。
- 无库检查使用 `npm test` 和 `npm run build`。涉及库内行为时另跑 `npm run test:library`。不得要求下载角色库才能运行核心测试。
