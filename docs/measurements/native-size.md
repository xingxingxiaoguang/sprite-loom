# 先定角色投影大小，再选画幅

2026-12-15 · 基线 `3ca2b51` · [执行规则](../../PLAN.md#执行规则)

## 要裁决的事

同一角色按目标尺寸设定像素密度后，能否让画布负责容纳动作、让角色在不同画幅保持同一尺度？原有自动取景保留。现有替代方案是手算 `framing.extent`，自行填写偏移和源哈希。新入口只声明每个模型单位占多少原生像素，沿用共同枢轴和各动作的实际姿态。放不下时明确报错，禁止逐段缩小。

开发用无库移动平面与正装女士，冻结实现后核对四向标记和维修工。真实素材均已开放，只检验新取景方式。两人均取库内角度、待机、行走、翻滚，24 帧，保持时钟和投影方向，不加权、不描边。以 96 格画布、每单位 38 px 为起点。只扩大画布到 128，再保持 128 把密度提到 50。各在原尺寸原速对照。第一对检查相对枢轴的占用与逐格差异，第二对看五官、衣饰、发梢和手脚分离是否可读。投影包围框与成品透明边界分开记录。

通过条件是预检能读到每个动作实际投影，定密度时不因换画框改变比例，组合动作与四向不暗改密度，触边、锁冲突或非法密度须拦截，原自动工程保持不变。若投影一致但实际像素有差异，要查明原因再决定能否承诺逐格复用。比较完整 CLI 时间、峰值内存与图集字节，沿用现有 192 MiB 图集上限。画质取舍保留对照，不从本例推出通用最小尺寸。

追加诊断只看 128 格画布、每单位 38 和 50 px 的两组普通输出。两角色沿用[正装女士](part-pilot.md)和[维修工](part-transfer.md)已确认的眼部来源。按 1 倍登记两处，使用原三段时间和取景核对整个图集逐字节不变，只数待机、行走中至少一眼对原色有贡献的帧。用来区分看起来像眼睛的眉毛和真实眼部贡献，不据此调参或把双点数当作审美评分。

## 从等距模板迁移什么

用户提供的 `isometric-pixel-template` 在 `course/composition/README.md` 里从最终需要辨认的关系倒推物体要占几格。`src/config.js` 和 `src/core/framing.js` 分开处理投影和取景范围。默认投影的垂直单位对应一格，缩小裁取范围只减少画面内容。`references/README.md` 用同一小尺寸下直接缩小与重新归纳的灯塔、工人、帆船区分造型问题和像素不足。细索则用带真实端点深度的投影宽度处理。示例画幅、2:1 机位、手工模型比例和特定细索宽度都不作为角色渲染的默认值。

角色工程沿用任意正交角度和原始 GLB。显式 `pixelsPerUnit` 令正交范围等于 `size / pixelsPerUnit`。所有动作和方向相对同一枢轴取并集，画布须容下这个范围和每侧一格边界，描边时每侧两格。自动构图时增删动作仍可能改变中心。想固定中心就保存预检的取景锁。见[操作说明](../ai-workflow.md#画幅与像素密度)与[可重放工程](../../jobs/native-size.json)。

## 决定与证据

**采用定密度取景，增加 128 px 档。** 64 px 的现有库图继续用于浏览和边界回归。人形画质工作先用约 90 px 高的站姿对照，其他比例从目标交付重新量。自动工程未填密度时仍按整套动作适配，内部采样和光照没有变化。

| 画幅 / 每单位像素数 | 正装女士待机实际高度 | 行走高度 | 维修工待机实际高度 | 行走高度 |
| --- | ---: | ---: | ---: | ---: |
| 96 / 38 | 69–70 | 67–70 | 70–71 | 68–72 |
| 128 / 38 | 69–70 | 67–70 | 70–71 | 68–72 |
| 128 / 50 | 91 | 88–91 | 92–93 | 90–94 |

两人三段共 144 帧，96 / 38 与 128 / 38 在四周各补 16 格透明留白后，成品 RGBA 全部相同。放大留白没有增加角色细节。128 / 50 下正装女士待机首帧几何高 90.71 px、维修工 92.22 px。翻滚时人物自然缩短，实际高度分别为 32–89 和 39–91 px。六个工程无错误、警告或排队项。复核页按交付时钟播放，六段均走完 24 帧。原生大小下能看到正装女士的发梢与鞋跟、维修工帽沿和背带。额外像素让这些结构更容易区分，斜视仍有部分眼点贴近发缘或帽沿。没有做人工偏好调查。

| 至少一个眼部源块贡献原胜出色 | 正装女士待机 | 正装女士行走 | 维修工待机 | 维修工行走 |
| --- | ---: | ---: | ---: | ---: |
| 128 / 38 | 24 | 4 | 9 | 3 |
| 128 / 50 | 24 | 24 | 24 | 21 |

四次诊断的图集和动作清单与无标注版逐字节一致。维修工行走第 3、4、22 帧仍无眼部精确贡献。这里只统计源块参与选色，无法保证观众读到了眼神。样本来自同系列模型，密度改变也会改变像素相位，不能断言任何角色在 50 px / 单位或更高密度下都更清楚。

| 三段完整工程各一次 | 96 / 38 | 128 / 38 | 128 / 50 |
| --- | ---: | ---: | ---: |
| 正装女士耗时 / 最高 RSS | 1.30 s / 164.1 MiB | 1.40 s / 175.2 MiB | 1.49 s / 180.1 MiB |
| 正装女士 PNG 字节 | 46,769 | 58,681 | 75,923 |
| 维修工耗时 / 最高 RSS | 1.26 s / 154.5 MiB | 1.42 s / 171.7 MiB | 1.51 s / 171.8 MiB |
| 维修工 PNG 字节 | 51,411 | 65,080 | 82,985 |

Node.js 22.23.5，macOS `/usr/bin/time -l`，部分测量同其他检查并行。单次数据只供估算。192 MiB 限制分别针对顶点缓存和未裁切图集，不能当作进程峰值上限。

无库平面夹具覆盖扩框、换动作、描边、超限与锁定冲突。四向标记在每单位 24 px 下保持 48 px 高度和偏心枢轴，单向放得下的 96 格画布在四向预检中正确拒绝。工作台能选 128 档并读回新工程，在待机与行走间切换。旧双动作样例预检去掉新增投影字段后与基线一致。无库 104 项、带库 29 项、默认构建、175 组规格与形变、48 组起点、库内 148 条目各抽一段通过。未重建资产库。

## 复验

按[初始化说明](../init.md)准备资产库。从仓库根运行，使用新目录。可在工作台成品预览同时选择某个 `game/` 中的两个文件复核。下列脚本按首向单独解码，检查同密度扩框、时间不变与眼部来源。测单次耗时可另用 `/usr/bin/time -l node scripts/cli/spriteloom.js project jobs/native-size.json "$run/timed"`。

```sh
mkdir -p assets/runs
run=$(mktemp -d "$PWD/assets/runs/native-size-XXXXXX")
node --input-type=module - "$run" <<'JS'
import {readFileSync as read} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {readActionSet} from './tests/fixtures/read-action-set.js'
import assert from 'node:assert/strict'
const root=process.argv[2], job=JSON.parse(read('jobs/native-size.json'))
const run=(args,input)=>{
  const result=JSON.parse(execFileSync(process.execPath,['scripts/cli/spriteloom.js',...args],{
    input:JSON.stringify(input)
  }))
  assert.deepEqual([result.errors,result.warnings,result.queue],[[],[],[]])
  return result
}
for(const [id,eyes] of [
  ['womgl-formal',[['0/1/1','0/0/0','0/0/3'],['0/1/3','0/0/0']]],
  ['mengl-worker',[['2/4/0','2/0/0','2/0/1'],['2/4/1','2/0/0','2/0/1']]]
]){
  const packs=[]
  for(const [size,pixelsPerUnit] of [[96,38],[128,38],[128,50]]){
    const path=root+'/'+id+'-'+size+'-'+pixelsPerUnit
    const r=run(['project','-',path],{...job,source:'library:'+id,size,pixelsPerUnit})
    const pack=readActionSet(path+'/game')
    packs.push(pack)
    const heights=pack.manifest.actions.map(a=>{
      const h=a.frames.map(f=>{
        const px=pack.pixels(f),alpha=(v,i)=>i%4===3 && v>0
        const row=i=>Math.floor(i/(4*size))
        return row(px.findLastIndex(alpha))-row(px.findIndex(alpha))+1
      })
      return [a.id,Math.min(...h),Math.max(...h)]
    })
    console.log(id,size,pixelsPerUnit,heights,read(path+'/game/atlas.png').length)
    if(size===128){
      const pins=eyes.map(([detail,...over])=>({detail,over,weight:1}))
      const edit={type:'details',details:{sourceHash:r.framing.sourceHash,pins}}
      const probe=run(['revise',path,'-',path+'-query'],edit)
      for(const file of ['/game/atlas.png','/game/actions.json'])
        assert.ok(read(path+file).equals(read(path+'-query'+file)))
      console.log(probe.details.slice(0,2).map(d=>d.status.filter(row=>row.includes('kept')).length))
    }
  }
  const [a,b,c]=packs
  for(const {id:clip,frames} of a.manifest.actions)for(const [i,f] of frames.entries()){
    const px=a.pixels(f), padded=Buffer.alloc(128*128*4)
    for(let y=0;y<96;y++)padded.set(px.subarray(y*384,(y+1)*384),((y+16)*128+16)*4)
    assert.ok(padded.equals(b.pixels(b.action(clip).frames[i])))
    for(const other of [b,c]){
      const frame=other.action(clip).frames[i]
      assert.equal(frame.durationUs,f.durationUs)
      assert.equal(frame.sourceSeconds,f.sourceSeconds)
    }
  }
}
JS
```
