# 主题配色的第一道检查

2026-12-15 · P4 选题 · [主计划](../../PLAN.md) · [换色边界](../production-roadmap.md#表面与配色边界) · [两套主题的验收要求](../production-roadmap.md#可选的三项创作实验)

**先验证能否保持原画的色组归属。** 基线 `9b3478a`。一次选择能生成整套第二主题，有独立的创作价值。相比之下，头部跟随还缺原速可见的返修证据，节奏已有逐格编排，右拳还受[方向遮挡](directions.md#原速检查与边界)限制。暂不投入新的运动处理或二维重建。

本轮只裁决两种低成本方法是否足够。要求几何、画布、遮挡、运动、光照与覆盖不变，只改指定色组，允许两个组临时同色、随后分开。任何非目标组跟着改变都足以否决严格隔离。画质和审美选择另验。

## 两个反例

1. **只从成品 RGBA 替色。** 两块不同材质分别占据两个像素，最终同色。只给其中一块换色时，单凭 RGBA 无法区分。用屏幕区域另行圈选还要处理换向、运动和遮挡。远行者 2.75 头身有 9 个材质，源材质可作分组线索。星帽法师用一个材质和一张 1024 × 1024 的贴图，整材质替换会同时涉及脸、衣服、眼睛和饰品。
2. **改源后按新颜色重算。** 固定可见表面。一个像素内有 A、B、C 三种颜色，精确票为 4、5、7。A 与 B 各通道只差 20，按[实际归并规则](../../src/pipeline/render/resolve.js)互相支持。三者得分 332、352、336，B 胜。只把 A 改成远离另两色的 D，C 以 336 胜。原来属于 B 的像素跟着换了归属。将票数按比例扩至 8 × 8、16 × 16，结论相同。覆盖和代表面一直未动。

## 真素材上能否发生

用星帽法师入库镜头，64 × 64，24 格。只把源贴图中等于 `#544f7e` 的 256 个纹素临时换成 `#f26a35`，其余颜色不动。该紫色取自 Idle 首格在常亮档可见的紫色样本。毛边、阴影与渐变不按相近颜色扩选。这个探针用于定位依赖关系，尚未定义整件服装的语义色组。

| 动作 | 结果 | 改变的像素格次 | 原色不属于目标四档 | 其中至少一通道差 ≥48 | 存在非目标变化的帧 |
| --- | --- | ---: | ---: | ---: | ---: |
| Idle | 原始 | 378 | 237 | 1 | 24/24 |
| Idle | 稳定 | 422 | 324 | 24 | 24/24 |
| Walking_A | 原始 | 320 | 196 | 5 | 24/24 |
| Walking_A | 稳定 | 268 | 158 | 4 | 24/24 |

稳定成品改变的 690 个格次中，**至少 482 个**原色无法由目标纹素在任一光照档产生。部分仅差一两个通道值。48 取自现有近色投票半径，单列较大变化，不能推断可见缺陷数。相同的输出色也可能由别的纹素产生，因此计数只给下界。原始对照已出现同类变化，运动拟合并非必要条件。

首个明显反例在 Idle 第 1 格 (26,31) 肩部，`#534f7e` 变成 `#bb5027`。原 8 × 8 投票中，`#534f7e` 为 22 票、支持度 1817，目标 `#544f7e` 仅 4 票、1799。修改后该处出现橙色。Walking_A 第 8 格 (29,31) 同样从 `#54507f` 变成 `#f26a35`。两段全部 48 格原成品与入库图集逐字节相同，修改前后透明度一致，撤销后原始和稳定像素全部恢复。两段共 6 次求解约 5.86 s、进程峰值 RSS 262.6 MiB，包含重复验证。没有测量用户返修分钟或原速偏好。

## 技术取舍

后续[胜出色来源试验](palette-sources.md)已撤回下述候选。原投票可以保留，但一个追踪点无法消除等色贡献者之间的归属冲突。

保留改源重烘，用于希望纹理变化重新影响画面的情况。严格隔离的下一项候选是沿用[颜色锚点](../../src/pipeline/render/trace.js)的规则，在**原有投票结束后**找出同一可见图元中提供胜出颜色、距中心最近的实际样本。保留该样本的源引用和光照档，再应用显示色。加密采样未命中要回到粗格，不能用几何代表面、运动组号或屏幕坐标代替颜色来源。多个同色样本来自不同部位时需要专门核对，不能假定能推断出作者意图。

先用可手算的双材质、贴图、同色合并再分离、遮挡和 4 / 8 / 16 三档采样验证。要求未启用时 0 像素变化，开启时非目标 0 变化，原始几何归属、档位和真实短亮点不变。选定色表后不得重新投票。若必须逐帧标注或无法保留真实来源，撤回候选。保留 `Running_A`、`Spellcast_Long` 和新方向作为未参与本次配色试验的复核，既有开发素材均不算独立盲测。跨角色推广前另选独立源。

## 复验

在仓库根目录运行。前两条无需角色库，覆盖既有材质和纹理夹具、同色退化及归并前换色反例。

```sh
node --test tests/unit/surface.test.js
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { resolvePixels } from './src/pipeline/render/resolve.js'
// Two equally colored materials in one frame.
const pair = resolvePixels(2, 1, { primitive: [0,1,2], textured: [false,false,false] })
const A = 0xff141414, B = 0xff282828, C = 0xfffafafa, D = 0xff3535f2
const show = (a,b) => pair({faces:[1,2,0,0], rgba:[a,b,0,0]})
const both = show(A,A), left = show(D,A)
assert.deepEqual(both.face, left.face)
assert.deepEqual(both.cover, left.cover)
assert.equal(both.color[0], both.color[1])
assert.notEqual(left.color[0], left.color[1])
assert.deepEqual(show(A,A), both)
// One primitive, three regions of a texture, one lighting band.
for (const density of [4,8,16]) {
  const solve = resolvePixels(1,4,{primitive:[0,1],textured:[false,density>4]})
  function render(accent) {
    const grid = n => ({
      minified:[0,Number(density===16)], bands:new Uint8Array(n*n),
      faces:new Uint32Array(n*n).fill(1),
      rgba:Uint32Array.from({length:n*n},(_,i) => i%16<4 ? accent : i%16<9 ? B : C)
    })
    let used = 4
    const answer = solve(grid(4),(_,n) => { used=n; return grid(n) })
    assert.equal(used,density)
    return answer
  }
  const plain = render(A), colored = render(D)
  assert.deepEqual(plain.cover, colored.cover)
  assert.deepEqual(plain.face, colored.face)
  assert.equal(plain.color[0], B)
  assert.equal(colored.color[0], C)
  assert.deepEqual(render(A), plain)
  console.log(density, 'B -> C')
}
JS
```

有[当前库](../init.md#本批离线复现标识)后重放。全部修改只发生在内存中。最后两列分别给出有非目标变化的帧数和首个较大变化的帧号、坐标、原色及新色。

```sh
echo '{"source":"library:adventurers-mage","clip":"Idle","loop":true,"anchor":"color","votes":true,"points":[{"frame":1,"x":26,"y":31}]}' | npm run -s loom -- trace -
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { Color } from 'three'
import { makeScene } from './src/bake.js'
import { captureGeometry } from './src/inputs/cache.js'
import { bakeCache } from './src/pipeline/bake-cache.js'
import { readActionData } from './tests/fixtures/read-action-set.js'
const id = 'adventurers-mage', dir = 'assets/generated/public/library/'
const file = new Uint8Array(readFileSync(dir + id + '.glb')).buffer
const framing = JSON.parse(readFileSync(dir + 'index.json')).find(e => e.id === id).framing
const src = 0x544f7e, dst = 0xf26a35
const colors = new Set([0.24, 0.56, 1, 1.45].map(f => new Color(src).multiplyScalar(f).getHex()))
const lib = readActionData(JSON.parse(readFileSync(dir + id + '.json')),readFileSync(dir + id + '.png'))
for (const clipIndex of [0, 1]) {
  const world = await makeScene({ model:'glb', action:'motion', file, clipIndex, loop:true, frames:24, size:64, framing })
  const maps = new Set()
  world.scene.traverseVisible(o => { if (o.isMesh) maps.add(o.material.map) })
  assert.equal(maps.size, 1)
  const { image: { data, width, height } } = [...maps][0]
  assert.equal(data.length, 4 * width * height)
  const offsets = []
  const rgb = (bytes, p) => (bytes[p] << 16) | (bytes[p+1] << 8) | bytes[p+2]
  for (let p = 0; p < data.length; p += 4) if (rgb(data, p) === src) offsets.push(p)
  const paint = c => { for (const p of offsets) { data[p] = c >> 16; data[p+1] = (c >> 8) & 255; data[p+2] = c & 255 } }
  const cache = captureGeometry(world, 24)
  const run = () => bakeCache(cache, world.camera, { model:'glb', size:64, loop:true, timeline:world.timeline })
  const base = await run()
  paint(dst)
  const edited = await run()
  paint(src)
  const undo = await run()
  const frames = lib.action(world.clip).frames
  for (const stream of ['raw','stable']) {
    let changed = 0, outside = 0, affected = 0, firstLarge, large = 0
    for (const [i, { pixels:a }] of base[stream].frames.entries()) {
      const b = edited[stream].frames[i].pixels
      assert.deepEqual(a, undo[stream].frames[i].pixels)
      const old = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
      const next = new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
      if (stream === 'stable') assert.deepEqual(Buffer.from(old), lib.pixels(frames[i]))
      const before = outside
      for (let q = 0; q < 4096; q++) {
        assert.equal(a[q] >>> 24, b[q] >>> 24)
        if (a[q] === b[q]) continue
        changed++
        if (colors.has(rgb(old, 4*q))) continue
        outside++
        if ([0,1,2].some(k => Math.abs(old[4*q+k] - next[4*q+k]) >= 48)) {
          large++
          firstLarge ??= [i+1, q%64, q>>6, rgb(old, 4*q).toString(16), rgb(next, 4*q).toString(16)]
        }
      }
      if (outside > before) affected++
    }
    console.log(world.clip, stream, offsets.length, changed, outside, large, affected, firstLarge)
  }
}
JS
```
