# 低分辨率下的角色辨识与部件控制

2026-12-15 · [当前裁决](../../PLAN.md) · [权重实测](details.md) · [操作方法](../ai-workflow.md#细节权重)

本次只调研和复核已有输出，不改生产管线。要判断提高权重能否独立控制双眼的表达。以 `279a709`、[原扫描工程](../../jobs/details.json)和原 16 倍双标注为基线。对照保持原样与两项同调到 64 倍，固定允许覆盖的源块、姿态、原库镜头和 64 px。开发例为正装女士 Walk，交叉检查 Idle、Wave、Roll，全部已开放，无新留出。只重放现有 CLI，统计新增格、双点同现与跳过原因，核对未授权格与透明度不变。若上限仍绕不过面积、遮挡或间距约束，就排除靠继续调权重控制五官形状。即使同现增加，也不以计数代替侧转、闭眼和遮挡验收。

## 哪些已有生产依据

| 证据 | 可借鉴的机制 | 证据边界 |
| --- | --- | --- |
| [Motion Twin 美术 Thomas Vasseur 讲《死亡细胞》](https://www.gamedeveloper.com/production/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-i-dead-cells-i-) | 先用像素设定稿确定角色，再建模和制作动作。文中的角色在游戏里约高 50 像素。 | 已发行游戏的制作复盘。作者明确说低分辨率渲染仍有细节损失和闪动。可借鉴的是先定目标尺寸下的形象。 |
| [《仙境传说》ACT 格式的社区记录](https://ragnarokresearchlab.github.io/file-formats/act/#sprite-anchors) | 头部等独立精灵通过锚点与身体对齐。可以复用一幅画好的头部，同时跟随身体动作。 | 社区记录，非官方开发说明。只说明相对定位，不能推断该游戏有三维五官求解。 |
| [Spine 面部控制示例](https://esotericsoftware.com/spine-examples-mix-and-match#Face-control)与 [Unity Sprite Swap](https://unity.com/releases/2019-2/artist-and-designer-tools) | 前者让眼、口、鼻跟随头部控制骨骼，后者能给部件分组、设标签，在动画中切换睁眼和闭眼。 | 成熟的部件控制方式。两者都需要准备素材和动作关系，不负责在任意 GLB 上自动辨识眼睛。 |
| [PixelOver 的 3D Image 与 3D Animated Image](https://docs.pixelover.io/manual/scene/#3d-image) | 平面图像可跟随相机朝向，可附法线或深度图。 | 提供混合三维和二维的基本构件。原始图像仍会受投影尺度影响。 |
| [Sprited 的八种比较](https://blog.sprited.ai/pixel-art-from-a-3d-hero-no-dithering-eight-ways-compared)与[后续实现](https://blog.sprited.ai/pixel-art-from-a-3d-hero-part-2-held-parts-steady-heads-and-ragnarok-s-colours) | 衣领镶边靠优先级，眼睛则按转角切换小图案，并与头部共用像素落点，按刘海遮挡决定是否显示。 | 最接近本例的开发日志，处于试玩阶段。作者的角色约高 90 像素，且保留头部图案时有头发冻结问题。不能直接套其眼睛尺寸、角度阈值或性能数据。 |
| [Kuo 等的 Feature-Aware Pixel Art Animation](https://yongliangyang.net/docs/pixelAnim_pg16.pdf) | 联合看特征线形状及其跨帧变化，适合借鉴到条纹、徽章边线等结构的验收。 | 二维关键帧研究。论文 §5.2 指出不同特征线仍可能粘连。双点间距需[单独检查](semantic-layout.md)。 |

## 两项权重都拉到上限的对照

按[复验命令](details.md#复验)生成 `$run/scan`、`$run/edit.json` 和 `$run/marked` 后执行下列命令。只需执行到第一次 `revise`，不需测速。

```sh
node --input-type=module - "$run" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
const dir=process.argv[2]
const edit=JSON.parse(readFileSync(dir+'/edit.json'))
for(const pin of edit.details.pins) pin.weight=64
writeFileSync(dir+'/max.json',JSON.stringify(edit))
JS
npm run -s loom -- revise "$run/scan" "$run/max.json" "$run/max" > "$run/max-report.json"
node --input-type=module - "$run" <<'JS'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {readActionSet} from './tests/fixtures/read-action-set.js'
const dir=process.argv[2]
const read=name=>readActionSet(dir+'/'+name+'/game')
const original=read('scan'), a=read('marked'), b=read('max')
for(const [name,pack] of [['marked',a],['max',b]]){
  assert.deepEqual(pack.manifest,original.manifest)
  const report=JSON.parse(readFileSync(dir+'/'+name+'/author/report.json'))
  for(const d of report.details){
    const diff=[], both=[]
    pack.action(d.id).frames.forEach((f,i)=>{
      const expected=original.pixels(f), before=a.pixels(f), after=pack.pixels(f)
      if(d.edits[i].length===2)both.push(i+1)
      for(const e of d.edits[i]){
        const k=(e.y*64+e.x)*4
        assert.equal(expected[k+3],255)
        assert.equal('#'+expected.toString('hex',k,k+3),e.before)
        expected.write(e.after.slice(1),k,'hex')
      }
      assert.deepEqual(after,expected)
      for(let k=0;k<after.length;k+=4)
        if(before.readUInt32LE(k)!==after.readUInt32LE(k)) diff.push([i+1,k/4%64,Math.floor(k/256)])
    })
    console.log(name,d.id,d.changed.filter(Boolean).length,both,diff)
  }
}
JS
```

| 动作 | 16 倍有改色的帧数 | 64 倍有改色的帧数 | 逐格比较 |
| --- | ---: | ---: | --- |
| Idle | 24 | 24 | 完全相同，仅一处眼部改色 |
| Walk | 24 | 24 | 完全相同。只有第 10、13–15 帧同时改了两处。其余 20 帧中第二点未通过面积检查 |
| Wave | 17 | 24 | 第 10–16 帧各多一格，均为 (40, 12) |
| Roll | 4 | 6 | 第 22、24 帧各多一格，分别为 (40, 29)、(41, 15) |

96 帧合计仅 9 格不同。扫描和两次改稿的错误、警告、待复核队列均为空。对照与原图使用相同清单，记录外 RGBA 一致。此处双点是两个源块都发生了改色。侧转时自然可能只露一眼，不能要求任何姿态都显示两个点。这里测到的是权重的控制范围，没有判定新增的九格都应当出现。

## 给 SpriteLoom 的建议

把权重留给颜色竞争。对需要保留相互位置的特征，给创作者看**目标尺寸下的部件参考姿态**。例如 AI 在正面、斜侧和侧面各提出可读的眼距与落点，作者修一处或选一版。用同一局部原点处理双眼和脸部，保留头部转向和倾斜。表情、眼睑和遮挡按当前帧检查，遮挡不明确时回到自动结果。只用离散眼睛图案时，还要防止原眼部与图案叠成重影。头发和身体保持独立更新。

上游已有[小部件锚定设想](../production-roadmap.md#部件如何跟随角色运动)。当前[几何缓存](../../src/inputs/cache.js)不携带骨骼层级。后续若需要锚点，可在输入层采集少量控制点，或经表面追踪取得位置，无需先迁移引擎。有两个不同的问题需要分开验收。微移对照解释哪些帧因采样过线，部件试验判断眼距、转头与表情在原速下能否辨认。前者不能替代后者。

本轮只保留研究证据，未开发部件替换。后续若启动，先用同一套动作比较现有 16 倍、64 倍和头部相对落点。观察静态表情的跳变、真实闭眼保留、刘海与手的遮挡、发梢运动、标注次数和跨动作返工。引入穿透、冻结或需要逐帧重画就撤回。原有标注仍可单独使用。
