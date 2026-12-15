# 初始化 SpriteLoom 和角色动作库

命令从 SpriteLoom 仓库根目录运行，也就是含有 `package.json` 的文件夹。使用 Node.js 22.12+ 和 npm，本次复现使用 Node.js 24.13.0。只有直接下载源素材时需要系统 `curl`。建议预留 2 GB 工作空间，便于保留上一批成品和临时文件。

## 直接运行管线

```sh
npm ci
npm test
npm run build
npm run -s loom -- bake jobs/demo.json assets/runs/first
```

命令直接生成带复核队列的批次，详见[AI 工作流](ai-workflow.md)。需要人工预览时再运行 `npm run dev` 打开[工作台](http://127.0.0.1:5173/)。程序生成的测试场景、GLB 导入、对照、复核和透明导出不依赖角色库。默认构建只含工作台，即使本机已有资产也不会复制整库。浏览器不自动下载源素材。

## 复现完整资产库

**推荐随项目单独保管源包。** 在有资产的机器运行 `npm run library:pack`，会从已校验的 `assets/sources/` 生成 `assets/spriteloom-sources.zip`。把这个 ZIP 通过 Git 以外的方式带到新机器。源包中只有清单选中的原始文件。请勿用导出的精灵图集 ZIP 代替。

在新副本执行下列命令，把路径替换为实际源包位置。原始文件已解压时，`--from` 也接受以清单中 `relative` 为相对路径的目录。

```sh
npm ci
npm run init -- --from "/path/to/spriteloom-sources.zip"
npm run test:library
npm run dev
```

也可以把源包直接放在 `assets/spriteloom-sources.zip`，执行 `npm run init -- --offline`。此开关仅限制资产下载。完全离线安装 npm 依赖需要事先准备 npm 缓存。

**没有源包时**，安装依赖后执行 `npm run init`。先使用通过哈希校验的缓存，再尝试本地源包。默认源包里缺失的文件会按[模型清单](../scripts/library/sources.json)和[动作包清单](../scripts/library/motions.json)从固定提交或指定发布版本下载。源文件和压缩包均校验 SHA-256，来源与授权见[制作记录](library.md)。网络和上游配额均可能影响下载。已验证的文件可以在下次运行复用。

显式传入 `--from` 时只使用指定的完整输入，不联网回退。使用离线包获得的工作库与按清单下载后使用相同的流程。打开[角色动作库](http://127.0.0.1:5173/#library)，如之前已启动开发服务器，初始化后重启一次。

## init 执行的步骤

1. 按相对路径去重，校验 146 份源模型和 1 份共享动作 ZIP 的 SHA-256。相同原始文件只取一次。遇到损坏或限流 HTML 时中止，不把错误页写入缓存。
2. 按清单挑选原有动作、为同骨架角色组装共享动作、裁掉未用部分、处理头身比变体并生成飞行动作。对每份处理后的 GLB 再次核对哈希。清单是只读输入，初始化不会改写它。
3. 按角色统一取景，生成 148 份 GLB、148 张透明图集、各自的播放清单和一份索引。当前配方有 1,998 段动作，每段 24 帧、64 × 64，共 47,952 帧。
4. 核对全库条目、动作名、图集尺寸与像素哈希，生成整套成品 ZIP。再重放全库逐帧匹配原图集，进行微移对照。全部通过后才替换 `assets/generated/`。原始素材和手工文件请放在生成目录以外。

## 文件边界

| 目录或文件 | 内容 | Git |
| --- | --- | --- |
| `src/`、`src/samples/` | 管线、界面与无需外部文件的程序化样例 | 跟踪 |
| `scripts/cli/`、`jobs/` | 命令行入口与可共享的文本任务模板 | 跟踪 |
| `scripts/library/` | 下载、准备、烘焙、校验、复测和纯文本配方。配方只含来源、哈希、角色和动作元数据 | 跟踪 |
| `tests/`、`tests/integration/` | 无素材的单元测试与需要整库的集成测试 | 跟踪 |
| `docs/`、`PLAN.md`、依赖锁及构建配置 | 文档、实验方法、文本记录和运行环境 | 跟踪 |
| `assets/sources/`、`assets/spriteloom-sources.zip` | 模型及动作缓存和可移交的离线备份 | 忽略 |
| `assets/generated/public/library/` | 工作台从 `/library/` 读取的 GLB、PNG、index.json | 忽略 |
| `assets/generated/reports/` | production.json、sensitivity.json、spriteloom-64.zip | 忽略 |
| `assets/runs/` | CLI 产物、任务报告、回放参数、复核决定，独立于全库重建 | 忽略 |
| `assets/examples/` | 个人导出、历史试验截图、动图及复核包，init 不重建这些历史文件 | 忽略 |
| `dist/`、`node_modules/` | 构建输出和依赖 | 忽略 |

## 校验和交付

- `npm test` 独立验证管线、源文件校验和离线复现机制。无需第三方模型。
- `npm run test:library` 检查真实材质、多段动画、图集、交付 ZIP、共享动作原始轨道和 CLI 检索。请保留 `assets/sources/motions/` 下的 KayKit 动作包。只在完成 init 后运行。
- `npm run library:check` 核对来源、配方和图集与报告的一致性。渲染器更新后，完整的旧库仍可能通过。用 `npm run library:check -- --render` 每个条目抽一段重烘并逐像素核对图集。另见[悬停与翻滚的逐段回归](measurements/area.md#日常回归)。
- `npm run build` 生成纯工作台。需要随站点提供角色库时用 `npm run build:library`，再运行 `npm run preview`。两个构建目标都写入 `dist/`，后一次替换前一次。带库构建只附带运行时资产，不附带源包、原始缓存或报告。
- `npm run library -- animals-fox adventurers-mage` 适合已初始化后的局部调试，直接更新指定条目的图集和制作记录。正式交付前重新运行 init，确保导出包与扰动报告同步。
- 用 `git ls-files -- assets dist node_modules` 核对，正常结果为空。备份 Git 仓库不会备份原始模型。

## 遇到问题

- 下载配额或哈希错误时，先核对报错文件和清单。可改用已验证的完整源包，或等待上游恢复后重试。不要用错误页或临时下载结果覆盖清单哈希。
- 失败时保留上次成功的成品。若在最终目录切换期间中断，先检查 `assets/.previous`。当 `assets/generated` 不存在时，可将前者改名为后者。若两者都存在，先核对生成结果，再将备份移出工作目录。避免同时运行多个写库命令。
- 修改配方、动作或预处理算法时，用原始素材重建并核实新的哈希。项目只支持当前生产格式，无历史资产迁移步骤。

## 本批离线复现标识

2026-12-15，Node.js 24.13.0。[统一角色交付](measurements/directions.md)后用 `npm run init -- --offline` 从已校验的 147 份缓存重建全库。1.4 之前的库请重新初始化。新库每个角色有同名 PNG、JSON 和 GLB。成品 ZIP 内每个目录只含 `atlas.png` 与 `actions.json`，整库索引在 ZIP 根目录。此前另在空缓存核对了同一源包。源包包含完整的 KayKit Free 1.1 ZIP，无需手工解压其内部文件。

| 文件 | SHA-256 |
| --- | --- |
| `assets/spriteloom-sources.zip` | `93ad575a58a35ecc541604aedfb5391a43569400bb83fa5c21550fb181a2d8ba` |
| `assets/generated/public/library/index.json` | `d205ec44405d8b457b27d54494a02a57be6ab704edfebe727a5c92939d5a5561` |
| `assets/generated/reports/spriteloom-64.zip` | `96f77bb0010c098eba4efbc17ac80bdceb004528a4bccba3103eab0ca5383c5a` |
