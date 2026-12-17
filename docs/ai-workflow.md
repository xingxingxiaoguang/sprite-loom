# AI 本地创作流程

[项目入口](../README.md) · [任务样例](../jobs/demo.json) · [三档头身比](../jobs/walk.json) · [模块边界](architecture.md)

在含有 `package.json` 的目录使用 Node.js 22.12+。新副本先运行 `npm ci`。无需启动浏览器，任务、模型、选择和成品留在本机。命令行负责执行任务，接手项目的 AI 或创作者负责看图和判断。程序不会调用在线模型。

## 用最少的上下文工作

1. **只查需要的输入。** `npm run -s loom -- help` 返回约定和默认值。用 `list sprout`、`list 行走`、`list 远行者` 过滤角色或动作。外部素材用 `inspect path/to/model.glb` 读取动作名和时长。无需把整个资产清单放进对话。
2. **先做一小批。** 按项目目标选择角色、动作和不能损失的细节。先烘焙一个短动作，确认构图和表达，再扩到整组。试验只变一个因素。
3. **先读命令返回的 JSON。** 检查 `ok`、`errors`、`warnings` 和 `queue`。先看目标尺寸的 `sheet.png`，再按需打开 `compare.png` 和队列指定的图页。不要把 ZIP、二进制缓存或全部逐顶点证据贴进对话。
4. **只改有依据的事件。** 查看眼睛、薄结构、动作幅度、遮挡与接缝。接受候选或主动保留原样时，给出动作 ID、事件号、可见依据。证据不足时保持自动。候选无法修好的问题单独记录。
5. **验证后交付。** 重看变更动作的图页、时间和透明背景。同角色的动作集用 `revise` 交回整套。独立任务的 `decide` 只重烘指定项。每次生成使用新目录。

## 从三维表面重画整段动作

要试整套像素画风时，运行实验入口。示例需要[本批库](init.md)，也可以直接给普通动画 GLB。每次指定新目录。

```sh
npm run -s loom -- redraw jobs/redraw.json assets/runs/redraw
npm run -s loom -- redraw jobs/redraw-art.json assets/runs/redraw-art
npm run -s loom -- redraw jobs/redraw-layers.json assets/runs/redraw-layers
```

[默认画法](../jobs/redraw.json)、[共用色阶](../jobs/redraw-art.json)和[分层重画](../jobs/redraw-layers.json)都接受一组 `actors`。每个角色包含唯一英文数字标识 `id`、可选的显示名 `title` 和下节的 `project` 对象。相对模型路径以任务文件为准，任务文件名用 `-` 时从标准输入读取，路径相对当前目录。支持多动作、四方向、锁定取景、源时刻、显示时长、枢轴、裁切和外描边。旧格点的 `details`、`reviews` 与 `revise` 不适用于这条独立路径。要改画法，编辑文本任务后重新烘焙。

以下三条说明适用于省略 `layers` 的任务。

- 不填色彩字段时使用内置 38 色。可以给 [`palette`](../jobs/redraw-pocket.json) 数组，填 2 至 64 个不同的 `#RRGGBB`。开启外描边时第一色也用作轮廓。
- 需要指挥不同材质的明暗时，改用 `ramps`。每行用一个 `base` 匹配最接近的未受光底色。`shades` 依次给背光、阴影、中间调、向光面和边缘高光五个色值。所有行去重后共享 2 至 64 色。第一行的第一色兼作外描边。行决定参考色，整段求解可以在共用色表中取舍。
- `compare` 默认关闭。设为 `true` 可在同一个 `review.html` 里原速比较旧版、逐格、帧内、整段四种结果。先查看原尺寸，再放大审查明暗和动作。输出按角色分目录，每个 `<id>/game/` 内的 `actions.json`、`atlas.png` 为整段版。统计口径、复验与限制见[整段重画](measurements/redraw.md)。

### 试调几何、平涂和光照

任务顶层增加 `"layers": {}` 即可启用。以[王城骑士](../jobs/redraw-layers.json)为例，先看 `review.html` 的四格同步回放。几何图的深色标出长遮挡边的后侧，平涂图显示底色组的中间色，光照图显示三档。成品在 `<id>/game/`。同级 `layers/` 下的 `geometry`、`flat`、`light` 和 `tones` 分别导出三层与未加深内线的合成图，各有独立裁切清单。用清单还原到同一画布后比较。开启 `compare` 可以切换到原管线、上版重画、三档、三档加内轮廓四种画法。

- `geometry`、`flat`、`light` 分别接受 `spatial`、`temporal`。范围 0 到 2，默认 1。调高空间权重更倾向连成块，调高时间权重更倾向沿同一表面保持一致。调低可以放开小块变化。相同数字在各层对应各自的基准强度。
- `geometry.minSpan` 取 2 到 64 的整数，默认 3。控制连续遮挡边后侧格中心的最小横向或纵向跨度。`light.thresholds` 是暗灰、灰亮两个递增分界，范围 −1 到 1，默认 `[0.15, 0.59]`。提高第一个值可扩大暗面。`ink: false` 关闭额外的遮挡边加深，保留几何分区和原工程的外描边设置。
- 默认 21 组底色，每组固定三个档位，外加描线色。可传 `ramps` 代替，每行仍给五色，按原顺序从中选出三档递增色，亮度相邻差至少 18。最多 64 行且所有行合计去重后至多 64 色。不能同时传 `palette`。
- 单个库内角色、单方向，可用下列命令生成独立试调页。用浏览器打开，调节后重算整段，点「保存烘焙任务」下载 JSON，再用 `loom redraw` 交付。页面内含该视角的投影数据，文件较大。观察逐帧亮灰暗面积，并看动作中遮挡线是否断续。限制与反例见[验证记录](measurements/form.md)。

```sh
node tests/fixtures/layer-lab.js jobs/redraw-layers.json assets/runs/knight-lab.html
```

## 从一个 GLB 交付动作集

需要切换动作、确认构图和整套改稿时用 `project` 和 `revise`。独立样例、混合来源和单段对照图用 `bake` 和 `decide`。两条路径共用烘焙内核与事件图页。

先用 `inspect` 核对文件中的动作。复制[示例工程](../jobs/action-set.json)，修改 `source` 与动作选择。示例取用本地远行者，直接按普通文件打开。也可把自有工程放在 `assets/`，无需资产库。

```sh
npm run -s loom -- project jobs/action-set.json
npm run -s loom -- project jobs/action-set.json assets/runs/traveler
npm run -s loom -- project jobs/fox.json assets/runs/fox
npm run -s loom -- project jobs/flight.json assets/runs/flight
```

| 工程字段 | 约定 |
| --- | --- |
| `source` | 自包含 GLB 的路径或 `library:<id>`。库引用只选源文件，取景与循环由工程决定。路径相对工程文件。用 `-` 从标准输入传工程时相对当前目录。 |
| `size`、`direction` | 方格边长可选 32、48、64、96、128，默认 64。单向省略时使用 `{"id":"main","yaw":-0.25,"pitch":0.12}`。四向将 `id` 换成按顺序命名的 `ids` 数组，见[赤狐](../jobs/fox.json)。两角均用弧度。 |
| `pixelsPerUnit` | 可选正数。每个模型单位对应多少原生像素，全套动作与方向共用。省略时依据锁定镜头或自动取景。见[画幅与像素密度](#画幅与像素密度)。 |
| `layout` | 默认 `grid` 整格排布。`trim` 去掉逐帧空白并记录偏移。`rows` 按方向和动作分行，要求各段格数相等。 |
| `framing`、`outline` | 可把预检返回的 `framing` 整个写回工程来锁定构图。源文件哈希、方向和尺寸须匹配。`outline` 默认 false。四向锁还需保持原顺序和枢轴。锁定后越界会指出方向、动作与帧号，可扩大 `extent` 或移除 `framing` 重新确认。 |
| `details` | [细节权重](#细节权重)支持 `"scan"` 只读扫描，或按源版本传入标注。默认关闭。 |
| `pivot` | 可选的模型空间坐标数组，默认 `[0,0,0]`。清单同时给出 `pivot.point` 与未裁切画布上的 `pivot.canvas`，可用于落点或飞行枢轴。 |
| `actions[]` | 每项明确写 `id`、`clip`、`loop`。`clip` 为唯一源动作名或从 0 开始的序号。`loop` 为布尔值。`frames` 为正整数，默认 24，可逐动作指定。 |
| `id` | 方向和动作使用 1–80 个字母、汉字、数字、横线或下划线。动作内、方向内的 ID 各自忽略大小写后仍须唯一。 |

四向的观察位置围绕模型 Y 轴旋转。`yaw = 0` 时相机位于 +Z 一侧，之后每步增加 π/2，依次到 +X、−Z、−X。`pitch` 固定，正值为俯视，四向时绝对值小于 π/2。方向名由作者指定，先看首向确认素材朝向。按所有入选姿态的投影共同取景。角色不接地时可像[流星号](../jobs/flight.json)一样指定离轴枢轴。

省略输出目录只预检。核对 `actions` 中的源序号、名称和秒数，检查 `framing`、`pixelsPerUnit`、`pivot.canvas` 和 `views[]`。顶层 `origin` 对应首向。无效动作集中列在 `errors`，文件或工程级错误见 `error`。预检按实际所选帧取景。未锁定时更改动作集合可能改变尺度。单动作顶点缓存和未裁切的整张图集各限 192 MiB。四向按全部格数计算。

指定新目录后逐段生成。检查 `ok`、`warnings` 和 `queue`，保留待判断的事件。动作缺帧、空帧或触边时停止交付。成功后只交付 `game/` 下的两份文件。`author/` 含本机源路径、编辑历史与复核证据，留在本地。

1. 从 `actions.json` 按 `actions[].id` 选动作。`frames[]` 每格只记录一次 `sourceSeconds` 源姿态秒数和 `durationUs` 显示微秒数。后者逐格相加等于动作总微秒数。
2. 在 `directions[]` 找方向的下标 `i`。取当前帧的 `cells[i]`，按 `rect = [左, 上, 宽, 高]` 从 `atlas.png` 裁出。把裁块放在边长 `size` 的透明画布的 `offset = [左, 上]` 处。坐标从左上向右向下计像素，无需推算行列。
3. 整帧绘制位置为目标点减 `pivot.canvas`。若直接绘制裁块，再加 `offset`。`pixelsPerUnit` 与枢轴为全套共享。`directions[i].origin` 是模型零点的投影，离轴枢轴下可随方向变化。保留连续坐标到最后一步，角色自身位移已在图中。
4. 在工作台「成品预览」同时打开这两个文件，或选择顶层含两者的单角色 ZIP。上下换方向，左右逐格，打开「枢轴」核对落点。旧版清单请从源工程重建。

换方向保持动作及已过时间。切入新动作时从零计时，累计边界左闭右开。循环按总时长取余，单次到时停在最后一格。只有循环动作把首尾当作相邻姿态。见[独立读回示例](../tests/fixtures/read-action-set.js)与[四向验收](measurements/directions.md)。

### 画幅与像素密度

先看游戏里角色站立时应该有多高、能认出哪些特征，再给跑动、翻滚、抬手留足画幅。库里的 64 px 预览用于选材。要评估烘焙画质，先在计划交付的原生尺寸下看一段真实动作。

```sh
npm run -s loom -- project jobs/native-size.json
npm run -s loom -- project jobs/native-size.json assets/runs/native-size
```

1. 选好模型、动作、枢轴和方向。预检每个方向的 `views[].projected[]`，按 `id` 找参考动作。`first` 是首个采样姿态的投影宽高，`width` 和 `height` 各给出逐帧最小、最大值，单位都是原生像素。这里量的是几何包围框，包含道具和头饰。描边、遮罩和最终取整会改变成品边界。
2. 用目标高度反推密度。新密度 = 预检返回的 `pixelsPerUnit` × 目标高度 ÷ 参考动作的 `first[1]`。例如[正装女士](../jobs/native-size.json)在每单位 50 px 时，待机首姿投影高约 90.7 px。模型单位和身材比例因来源而异，换源时重新核对。需要保持角色间真实身高差的同单位资产，可统一使用同一密度。
3. 把密度写在工程顶层。保留动作和方向集合，只增加 `size`，会给四周增加留白。容纳不下时预检会报告最小几何画幅。改变动作集合时中心仍可能移动，确认整套后用 `revise` 的 `lock` 锁定。已有 `framing` 需要与密度一致。重新定尺度时移除旧锁和各动作的 `reviews`，重新预检、复核。
4. 原速看全身动作、脸部和衣饰，放大图只作定位。若目标只要求远景轮廓，按轮廓与动作验收。需要更清楚的五官时先核对角色本身占了多少格，再考虑下面的局部标注。放大播放器、改变每格内部采样和增加原生像素密度分开比较。见[实测与复验](measurements/native-size.md)。

### 细节权重

角色工程的实验入口。默认省略 `details`。适用于**本来可见、在缩小后整块消失**的小几何或单色贴图细节。扫描不替人决定眼睛、纽扣或反光哪一个更重要。

1. 复制[扫描样例](../jobs/details.json)，或给已有工程加 `"details":"scan"`。锁定取景可按原工程保留。扫描页在输出目录的 `author/details.html`，请保留旁边的文件与 `game/`。
2. 点角色或列表查看候选。白框是目标格，青色标出这块细节的可见样本。拖动权重试算示例帧，查看同组多少帧达到票数要求。点「加入标注」后可以切换动作继续选。同一源块只存一条规则，更新时会替换它的允许覆盖列表。检查这一列表，避免选中头发和手等遮挡物。
3. 下载改稿 JSON，交给 `revise`。改稿页可以原速播放本次加权前后的画面，按帧查看哪些格改变，哪些标注未生效。检查 `warnings`、`queue`、眼神、转向与闪动。修改权重会清除工程内旧的形变复核决定。选择尚未确定时保留两版。
4. 如果已有一版普通工程，传 `{"type":"details","details":"scan"}` 给 `revise` 即可生成扫描页。关闭用 `{"type":"details","details":null}`，也支持撤销和重做。换 GLB 后重新扫描。

```sh
mkdir -p assets/runs
run=$(mktemp -d "$PWD/assets/runs/details-XXXXXX")
npm run -s loom -- project jobs/details.json "$run/scan" > "$run/report.json"
# 打开 $run/scan/author/details.html 选择标注。下面用下载目录举例。
npm run -s loom -- revise "$run/scan" "$HOME/Downloads/details.json" "$run/weighted"
echo '{"type":"undo"}' | npm run -s loom -- revise "$run/weighted" - "$run/back"
```

**AI 共用相同数据。** 读取 `report.json` 的 `framing.sourceHash` 和逐动作、方向的 `details[].suggestions[]`。每项的 `preview.file` 相对输出根目录，`marked` 是图中从 0 开始的行优先采样下标。坐标、`before`、`after`、`hits` 和 `visible` 对应示例首帧。`frames` 从 1 开始，与 `locations` 和 `minimums` 一一对应。最多展示每帧前 12 项、每段前 32 组，`omitted` 计被截去的帧内项，`extraGroups` 计之后被截去的组。候选少不能证明没有损伤。

选中可信的 `pin`，按需求调整 `weight`，将完整的 `{sourceHash,pins}` 放进改稿指令的 `details`。也可直接存入工程。下面是示例源的一条可重放选择，不能照抄到其他模型。

```json
{
  "type": "details",
  "details": {
    "sourceHash": "2b608986111df6abb3ad513e7c855131d13196d608362f184cb38ab95e0a3285",
    "pins": [
      { "detail": "0/1/1", "over": ["0/0/0", "0/0/3"], "weight": 16 }
    ]
  }
}
```

`detail` 是扫描得到的源块，`over` 列出允许让出颜色的全部源块。存在未允许的精确贡献者时跳过该格。多组共同授权时可以显式合并允许列表。每个细节每帧最多改变一个有自身可见样本的前景格，沿用当帧光照。权重取整数 1–64，1 不主动补色。以示例的 6 / 64 票为例，9 倍只有 54 票，10 倍得到 60 票，才超过其余 58 票。高权重不能绕开遮挡和位置检查。

若只想补 A，又想让它避开原图已有的 B，请保留两条标注，把 B 的 `weight` 设为 1。B 已贡献前景胜出色时，该格和周围八格都不能再补其他标注。B 未贡献时不占位。删除 B 会同时移除这项保护。重烘后查 B 的 `kept` 与 A 的 `conflict`，再看是否发生跳位。见[单点避让对照](measurements/part-transfer.md#单点避让)。

重烘报告 `details[].status` 按帧再按标注顺序列出 `changed` 改色、`kept` 已有表达、`unseen` 未采到、`size` 面积不符、`spread` 分布过散、`blocked` 无合适位置、`weight` 票数不足、`conflict` 相邻冲突。`edits` 记录实际修改。扫描页的单格试算不处理多标注竞争。读回以重烘结果为准。当前限制见[验证记录](measurements/details.md)。

### 按动作编排

参考[跑步、出拳、待机](../jobs/transitions.json)。例如把出拳改成四格，展示 1.25 秒，第三格停留 0.65 秒。

```json
{"id":"punch","clip":"Punch_Right","loop":false,"frames":4,"includeEnd":true,"durationsUs":[200000,200000,650000,200000]}
```

- 默认源时刻均匀分布在 `[0, 源时长)`。单次动作可指定 `includeEnd: true` 均匀采到末姿，只有一格时取末姿。也可改填 `sourceSeconds` 数组，逐格给出严格递增的源秒数。只有明确单次才可取到终点。两种方式任选一种。
- 默认按源时长均分显示时间，累计到整数微秒。可用 `durationsUs` 数组逐格指定正整数微秒，数组长度均须等于 `frames`。预检的 `duration` 是源秒数，`durationUs` 是显示总微秒数，`plan.endsUs` 是逐格结束边界。延长停顿只改显示，不增加取样或改变拟合。
- 预览调速与重复播放不改交付。单段设置用 `durationsUs`，动作集与库清单用每格的 `durationUs`。`fps` 仅为名义速率。复核检查源时刻、循环方式与候选证据，单改显示时长可沿用相同证据的选择。旧版复核需重新确认。

### 改稿与撤销

用[五动作工程](../jobs/character.json)试跑。下面锁定看过的镜头，延长右拳第 15 格 120 ms，再撤销和重做。该停顿是验收样例。确认风格前先看成品。命令中的 `-` 可换成编辑指令 JSON 的文件路径。

```sh
mkdir -p assets/runs
run=$(mktemp -d "$PWD/assets/runs/actor-XXXXXX")
npm run -s loom -- project jobs/character.json "$run/initial"
echo '{"type":"lock"}' | npm run -s loom -- revise "$run/initial" - "$run/approved"
hold='{"type":"hold","id":"punch","frame":15,"addUs":120000}'
echo "$hold" | npm run -s loom -- revise "$run/approved" -
echo "$hold" | npm run -s loom -- revise "$run/approved" - "$run/held"
echo '{"type":"undo"}' | npm run -s loom -- revise "$run/held" - "$run/back"
echo '{"type":"redo"}' | npm run -s loom -- revise "$run/back" - "$run/again"
```

- `revise` 读取前一版的根目录。省略新目录可预检影响范围。`affected` 给出涉及的动作、方向、变更原因与帧号。`hold` 还列出源时刻、开始微秒、修改前后停留时间和新总长。`recomputed` 按 `{id,direction}` 列出实际重烘项。`hold` 和 `poses` 作用于该动作全部方向。预检时为空，正式生成时全量重算。`pendingReviews` 需等实际渲染才能核对候选。
- 改源姿态用 `{"type":"poses","id":"pose","sourceSeconds":[0,0.25]}`，数组长度须等于该动作格数。未锁镜头时，构图变化会影响所有动作。若已有选择失效，先在上次成功工程中恢复自动，再改姿态。
- `reviews` 给出证据，`queue` 只列待判断项。按目录内的 `pages` 路径检查上排原样和下排候选。例如 `{"type":"choice","id":"bend","event":1,"choice":"base"}` 只决定单向 bend 的第一个事件。四向必须再填 `direction`，如 `"direction":"右前"`。同号事件在不同方向独立，决定按方向存入工程的 `actions[].reviews`。帧号与事件号从 1 开始。`candidate` 采用候选，`auto` 清除覆盖。作用范围为 `clip` 时，查看整个动作。只改停顿可保留相同证据的决定。
- 每版都可独立改稿。撤销和重做只用本版 `author/` 与原 GLB，新选择会清除重做分支。手改时复制 `author/project.json`，用 `project` 从文件重建并开始新历史。迁移机器时更新 `source`。若换了源文件内容，移除 `framing`、`details` 和各动作的 `reviews`，重新检查动作引用、构图与标注。
- 失败时看 `error`、`errors` 与 `incomplete`。不会把部分结果发布为整套。完整复验见[五动作改稿记录](measurements/revision.md)。

`bake` 和 `trace` 使用库引用时复用该角色的入库镜头。要单独取景可直接指定 GLB 文件路径。动态 GLB 按所选姿态的投影取景，与只含这一动作的默认方向工程一致。

## 检查局部闪烁

用 `npm run -s loom -- bake jobs/hover.json assets/runs/hover` 烘焙六艘飞船。先看 `striker/sheet.png` 第 15–17 帧的金色面板和翼尖，再看挑战者号的舱盖与亮边。局部选色已在原始与稳定渲染中同时启用。`compare.png` 对比运动补偿及成品设置。用 `npm run test:library` 核对六艘飞船悬停、翻滚的[交付图集、闪回与显隐计数](measurements/area.md#日常回归)。单帧透明度跳变可另试 `edgeStrength`，不要用它调整机身内部颜色。

### 检查运动补偿引起的遮挡

运行 `npm run -s loom -- trace jobs/visibility.json` 查看星际巡逻员受击。第 6 帧右眼在原始投影中有 9 个可见样本，普通补偿后为 0，其他部件一起移动时有 10 个。此处的 `lostTo` 指向脸部。用[细节扫描](#细节权重)里的来源标识替换 `points` 中的 `{"visibility":"2/2/0"}`，可以检查其他小部件。仅支持无贴图 GLB，指定 `space: "aligned"`，省略 `anchor`、`votes`、`colorGroups`。复用工程时使用同一源、镜头、动作和源时刻。

- `traces` 每帧一项。按投票前每格 4 × 4 的可见样本统计。看 `raw` 原始投影、`aligned` 初次运动补偿、`together` 整幅使用目标的共同屏幕偏移。后两者的目标投影位置和深度相同。`shift` 以目标像素为单位，右下为正。
- 从整幅同移到普通补偿，`lostTo` 按新遮住目标的来源计数，`gainedFrom` 按让出位置的来源计数。两者可同时发生。目标顶点位移不一致时返回 `status: "mixed"`，只报告前两种计数，其余比较项为 `null`。
- 这是[只读对照](measurements/visibility.md)，不含重拟合、人工选择或后续画风处理。样本恢复不能证明最终成品可辨，也不能直接授权覆盖其他部件。若样本仍在而像素粘连，再查分隔带与选色。

### 查看分隔带

`npm run -s loom -- trace jobs/bands.json` 扫描正装女士整段出拳。也可提供无贴图 GLB、动作、`size`、`loop`、`space: "aligned"`、`points: "bands"`。复用工程时带上首向 `framing` 和同一时钟。省略 `anchor`、`votes` 和 `colorGroups`。与常规 trace 一样，不包含重拟合、手动决定与最终风格。查询不改图。

- `traces` 每帧一项，`count` 是帧数。每条 `bands` 的 `sources` 是三个不同的可见来源，顺序为左、中、右（`axis: "x"`）或上、中、下（`"y"`）。标识来自[细节扫描](#细节权重)。中间一段沿该轴宽度最多一格。它可以是分隔、笔画或遮挡物。
- `spans` 每项为 `[扫描线, 起点, 终点)`，终点不含。单位为输出格的 `1/density`，当前密度为 4。x 轴扫描时扫描线为 y，y 轴扫描时为 x。中间段共有 `samples` 个可见样本，其中 `kept` 个精确贡献了所在格的胜出色。零仅指本段未贡献，不能推断整块消失。
- `previous`、`next` 分别指向相邻帧 `bands` 数组中的编号，从 1 开始。单列、遮挡、闭合、来源变化或双向投影不吻合时不建立对应，用 `null` 表示。只有 `loop: true` 可跨首尾。编号只在本次查询内有效。
- 先按感兴趣的来源挑选，再核对原尺寸画面和[高密反例](measurements/bands.md#实际动作)。例子中第 12 帧的 `0/1/0 → 0/0/0 → 0/1/1` 有两个中间样本，均未贡献原色。仅凭连帧数会漏掉这一处。

### 追踪实际表面点

`npm run -s loom -- trace jobs/trace.json` 会在流星号悬停中寻找短时变色，返回一行 JSON。只读诊断，不生成图集。任何输入都可以手动指定点。以下任务无需安装库。

```sh
npm run -s loom -- trace - <<'JSON'
{
  "source": "sample:sprout", "action": "drift",
  "loop": false, "space": "raw", "anchor": "color",
  "points": [{ "frame": 1, "x": 32, "y": 32, "targets": [2, 6, 12] }]
}
JSON
```

| 字段 | 用法 |
| --- | --- |
| `source`、`action`、`clip`、`size`、`frames`、`includeEnd`、`sourceSeconds` | 与单个烘焙任务相同，外部路径相对任务文件。只查单个动作，默认 64 × 64、24 帧。 |
| `framing` | GLB 可选。复制工程预检的 `framing` 追踪首向。其他方向取 `views[i].framing`，补上同一工程的 `framing.sourceHash` 与 `size`。文件哈希和画布尺寸须匹配。按工程同步填写动作、帧数和源时刻。省略时沿用库镜头或普通文件的自动取景。 |
| `loop` | 必填布尔值。省略 `targets` 时检查实际相邻帧，只有 true 连接首尾。显式指定目标可以跨间隔，非邻接关系标为 `adjacent: false`。 |
| `points` | 数组。帧号从 1 开始，像素从左上角 (0, 0) 开始。[分隔带](#查看分隔带)与色组按帧输出。也可填 `"flashes"`，仅用于 aligned 下单个刚体运动组覆盖全部顶点的动作。自动搜索抵消整像素平移后的[强闪回候选](measurements/surface.md)。 |
| `space` | 默认 `raw`，跳过拟合。可选 `aligned`，用全片段拟合的投影补偿。两者都不执行短形变重拟合、复核决定、时序遮罩和描边。 |
| `anchor` | 默认 `geometry`，取 4 × 4 代表面的真实样本。`color` 取精确命中胜出色且最靠中心的真实样本，可能来自 4 × 4、8 × 8 或 16 × 16。两者都只代表一个点。 |
| `votes` | 可选布尔值，默认 false。开启后为每个落点增加当帧候选、密采样参照和纹理偏移对照。建议先用手动点查询。 |
| `colorGroups` | 可填[色组文件](../jobs/mage-groups.json)的相对路径或同结构对象。配合 `points: "groups"` 查整段。查局部时指定点并开启 `votes`。 |

先看 `traces[].source`。若起点有效，按请求顺序读取 `targets[]`。两端的 `position` 是连续画布坐标，`face` 为从 1 开始的缓存三角面号，`pixel.face` 是落点格的几何代表面，0 为背景。面号仅在本次拓扑及网格顺序下有效，输入变更后重新取点。

- `visible` 表示该表面点可见。对照 `pointColor`、`band` 和 `pixel.color`，区分点的受光和整格选色。几何点即使可见，整格也可能因覆盖不足而透明。
- `occluded` 附遮挡面 `occluder`，不提供被遮挡点的颜色。`outside` 表示投影出画，`empty` 表示没有起点。`uncertain` 保留退化、边界、共面或起点覆盖不足等原因。无可靠起点时目标列表为空。
- `pixel.grid` 是实际选色密度，`faceCount` 是该格命中的三角面数。`hits` 只统计胜出绘制批次，`trackedHits` 和 `trackedWinnerHits` 分别是其中来自追踪面的样本数和精确命中最终候选色的样本数。`winnerFaces` 统计提供相同胜出色的三角面数。近色也可能给胜出色加权。

### 查看一个像素的候选

执行 `npm run -s loom -- trace jobs/votes.json`。也可以在上面的无库查询中加 `"votes": true`。从 `source.pixel.votes` 和各目标的 `pixel.votes` 读取。先查点的可见状态和整格的 `pixel.color`。点被挡时，落点格的票属于当前可见表面。透明格中即使有少量命中，也没有可直接显示的颜色。

- `batch` 是基础格胜出的绘制批次。`base` 为 4 × 4，实际触发增采才有 `fine`。`used` 指定最终使用哪一轮，无命中为 null。加密未命中原批次会回退基础格。
- `base.minified` 表示胜出批次至少一个可见面的基础采样格沿某个屏幕轴跨越了两个或更多纹素。`base.bands` 列出该批次可见基础样本的光照档。缩小且单档时，即使基础轮过半仍触发 16 × 16 面积采样。其余带贴图像素在基础轮未过半时增采到 8 × 8。
- 每轮 `covered` 为全部可见样本数，分母为 `grid²`。`batches` 按覆盖和中心优先列出各批次，`hits` 是允许投票的批次样本数。`ranking` 按胜负排序，含颜色、精确票数 `exact`、加权支持 `support`、最近的精确命中在格内的零起点坐标 `nearest` 及精确贡献面 `faces`。`margin.delta / margin.max` 为前两名支持度之差除以 `48 × hits`，不足两色时无分差。
- `votes.sources` 只统计最终生效轮中精确命中胜出色的样本。按贴图原始 RGB `texel` 与光照档 `band` 分组，列出各组的 `exact`、`nearest`、`faces`，最近的组在前。无贴图时 `texel` 为 null。不同位置的同色纹素可能合在一组。运行 `npm run -s loom -- trace jobs/palette-trace.json` 查看[同面、同档、不同源色](measurements/palette-sources.md)的例子。追踪点不能代表整格的语义归属。
- `reason` 依次区分过半直出 `majority`、近色支持 `support`、精确票数 `exact`、中心距离 `center` 和行列顺序 `order`。未命中为 `miss`。`supportUsed` 为 false 时，支持分数只供分析。`exactWinner` 表示在同一批样本上只数精确票时的结果。
- `reference` 固定原批次，用比实际选色更密的两组网格重测深度与覆盖。实际为 16 × 16 时用 32 × 32 和 64 × 64，其余用 16 × 16 和 32 × 32。只列前两名，`candidates` 保留颜色总数。`phases` 固定原票位的面和光照档，尝试不同纹理采样偏移。`matched / total` 为允许替换的样本比例，`strong / count` 为最大 RGB 通道差至少 48 的偏移比例，`maxDelta` 为最大差值。它们都不写入成品。见[对照方法](measurements/votes.md)与[转光反例](measurements/area.md)。

### 按贴图区域复核色组

目标是检查一次划区能否跟随运动、转向和遮挡。此处仅读取原投票结果，不能通过 `project` 或 `revise` 换色。默认 `raw` 和可选 `aligned` 都遵守上面的[追踪范围](#追踪实际表面点)。有短形变重拟合或手动决定时，需单独核对成品。

1. 用 `npm run -s loom -- inspect 角色.glb` 读取 `sourceHash` 与 `surfaces` 中带贴图的源网格 `mesh`、材质 `material` 和贴图尺寸。序号从 0 开始。用局部 `votes: true` 查询。GLB 的 `votes.sources[]` 给出相应序号和最近精确票的源纹素坐标 `at`。原贴图左上角为 (0, 0)，坐标已应用 UV 变换与环绕。格内的 `nearest` 仍是采样坐标。
2. 参考[星帽法师分组](../jobs/mage-groups.json)保存 `sourceHash` 和 `regions`。每项用 `id` 命名色组，`material` 选源材质，`rect: [左, 上, 宽, 高]` 选整数纹素范围，右下边界不含。可加 `mesh` 限定网格。相同 id 可用多块区域。不同 id 在同一材质与网格上不得重叠。换源、越界、找不到引用或缺少贴图 UV 均报错。不要用临时面号或动作中的屏幕位置划区。
3. 运行 `npm run -s loom -- trace jobs/group-trace.json`。每帧一条 `traces`。覆盖至少一半的格子计入 `visible`。全部精确票同组计入 `single`，其中多个源 RGB 共用一组的格子另计 `shared`。两个及以上已知组同时命中记 `mixed`，一个已知组还有未指派票记 `partial`，全未指派记 `unassigned`。后面三种都不替作者选择。各组 `pixels` 只含完整单组格，`at` 是该帧第一处画布坐标，`examples` 也按画布定位。
4. 取帧号和坐标回查局部。下面复用原来的三个采样点，用标准输入时文件路径相对当前目录。检查 `votes.sources[].group` 与 `votes.grouping`。后者列各组精确票数、未指派票数和状态。无命中时为 `empty`。局部可查低覆盖格的投票，不能据此认定成品可见。

```sh
node -e "const j=require('./jobs/palette-trace.json'); j.colorGroups='jobs/mage-groups.json'; console.log(JSON.stringify(j))" | npm run -s loom -- trace -
```

首点 (37, 34) 的 5 票与 3 票都属于 `robe`。查看[六段实测及边界](measurements/color-groups.md)了解为何有些区域还需要指定源网格。

## 直接执行

```sh
npm run -s loom -- list sprout
npm run -s loom -- bake jobs/demo.json assets/runs/first
npm run -s loom -- decide assets/runs/first assets/runs/pick expression:2=candidate
npm run -s loom -- bake assets/runs/pick/replay.json assets/runs/repeat
npm run -s loom -- decide assets/runs/pick assets/runs/undo expression:2=auto
```

每次指定一个**新的输出目录**。示例首轮包含行走、表情和挤压弹跳。第二条复核命令只重烘 `expression`，把第 2 个事件的第 15–17 帧作为一个决定。蘑菇的整段候选仍在首轮目录，未因此改变。命令可同时接收多个 `id:事件号=选择`。单独输出目录中的队列只覆盖该次生成的动作。

临时试验可以从标准输入读取，不用给仓库增加任务文件。

```sh
npm run -s loom -- bake - assets/runs/edge-study <<'JSON'
{
  "defaults": { "source": "sample:sprout", "action": "pulse" },
  "clips": [
    { "id": "default" },
    { "id": "strong", "edgeStrength": 60 }
  ]
}
JSON
```

## 任务协议

顶层为可选 `defaults` 和非空 `clips` 数组。覆盖顺序为项目默认值、批次默认值、单条动作。每条动作独立完成或报错。未知字段会报错，避免拼写错误被忽略。

| 字段 | 含义 |
| --- | --- |
| `id` | 单条必填。批内唯一，1–80 个字母、数字、汉字、横线或下划线。对应子目录。避免仅大小写不同 |
| `source` | 必填，可共用。内置样例如 `sample:sprout`，库内角色如 `library:womgl-adventurer-4`，也可填自包含 GLB 路径 |
| `action` | 样例动作，默认 `motion`。可用值见 `list` |
| `clip` | GLB 动作名或从 **0** 开始的整数，默认 0。重名用序号。动作名按原文精确匹配 |
| `size`、`frames` | 默认 64、24。帧数为正整数，工作台菜单给出常用值 |
| `loop` | 可显式指定。内置样例默认循环，库动作沿用编选值。普通 GLB 动作未指定时返回 `unknown-loop`，清单为 null，按段内相邻帧计算 |
| `includeEnd`、`sourceSeconds`、`durationsUs` | 同[动作编排](#按动作编排)。前两项仅用于 GLB 内置动画 |
| `protect`、`edgeStrength`、`outline` | 形变保护默认 true，边缘稳定 0–100 默认 0，外描边默认 false |
| `innerStrength` | 内轮廓总强度，0–100。默认 0 关闭，工作台开启时为 55 |
| `innerColor` | 默认 `"auto"` 压暗局部颜色，也可指定六位十六进制 sRGB，如 `"#321b48"`。按线条权重与总强度混入，保留原透明度 |
| `innerDepth`、`innerCrease` | 遮挡边界和几何折痕的权重，均为 0–100，默认 100 和 20。只要遮挡线时设 `innerCrease: 0` |
| `innerAdaptive` | 默认 true，减淡已经有较大色差的边界。设为 false 可关闭色差衰减，几何覆盖仍影响线色 |
| `review` | 单条可选，指向匹配的 review.json。可用工作台导出的复核决定。切换素材、动作、相机或烘焙参数后重新烘焙并判断 |

输入的相对路径以任务文件所在目录为准，使用标准输入时以当前工作目录为准。输出路径以当前工作目录为准。外部 GLB 的回放记录会写入本机绝对路径。跨机器使用时调整路径并保留相同源文件。库内动作需要先按[初始化说明](init.md)重建角色库。

## 读取结果

标准输出是一条 JSON。成功退出码为 0，有任何失败时为 1。结构错误或输出目录已存在时查看 `error`。部分失败时查看 `errors`，成功的动作仍有产物，`replay.json` 只列出成功项。没有成功项时不会生成回放文件。

| 位置 | 用法 |
| --- | --- |
| `report.json` | 批次摘要与每个动作的尺寸、帧率、取景、差异指标、检出帧、图页帧号、有效选择。图像路径以动作子目录为准。摘要的 queue 路径以批次根目录为准 |
| `replay.json` | 可直接交给 bake。保留已解析的烘焙参数和复核路径，复核文件按当前目录引用 |
| `<id>/sheet.png` | 透明成品图集。按 report 的 layout.columns 从左到右逐行读取，末行空格跳过 |
| `<id>/sequence.zip` | 全部透明 PNG、settings.json 和适用的 review.json。未写入对照背景、数字或诊断色 |
| `<id>/compare.png` | 每组上排原始渲染、下排当前成品，按帧号顺序排列。橙色数字标记检出帧 |
| `<id>/event-*.png` | 上排保留原样，下排采用候选。包含相邻帧。橙色标出当前事件。整段选择要查看全部页 |
| `<id>/review.json` | 有候选时生成。若手动处理，只改 events 中的 choice。事件和图页帧号从 **1** 开始，JSON 数组下标从 0 开始 |

`segment` 的选择作用于该连续片段，其他决定保持不变。开启边缘稳定后，掩码变化可能延伸到相邻帧。`clip` 只有一个决定，作用于全部姿态。`auto` 使用自动判断，`base` 保留原样，`candidate` 使用候选。状态为 `unavailable` 时不能强制使用。

队列只列需要判断且仍为自动的事件。警告 `clipped` 表示前景触及边缘，`unsupported`、`insufficient` 和 `unfitted` 表示无法可靠提出补偿。空队列不能证明动作质量。剪影指标包含转动和遮挡。局部 RGBA 指标只在样例提供观察区域时出现。只有循环动作计入首尾，单格无相邻帧。实际切换要另看上段收势与下段起手。
