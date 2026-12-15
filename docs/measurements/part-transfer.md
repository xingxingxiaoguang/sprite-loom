# 一次眼部选择能否复用

2026-12-15 · 基线 `c4e0ff3` · [预先确定的样本和门槛](part-pilot.md#最小落地与停止条件) · [眼点与留白](semantic-layout.md)

## 试验约定

只裁决固定视角下一次选版能否减少其他动作返工。庄园领主和维修工使用原库镜头、64 px、每段 24 帧和原时钟。先扫描 Idle、Walk，在这两段确认眼部来源与可让位表面，按来源编号排 A、B。沿用之前单点试算的 21 倍，双点也用同一权重。对照原样、A、B、AB。原图已经画出的点保留。若无法确认来源，保留原样并记录原因。

先看原速与原尺寸，再看放大细节。斜视允许单点，优先能读清、与发缘和眉毛有区分、没有无故闪动的版本。完全相同时保留更少标注。两人的来源、承接面、配方都写定才打开 Run、Run_Left、Run_Right、Wave、Roll。按相同镜头重烘七段，对照原样、选版和 AB，交换显示位置。留出不再调权或重选。

至少 8/10 段无需重标、逐帧修订，且相对原样和直接 AB 确有可见收益，才考虑把成组预览接入复核页。已有好结果不算新增收益。出现穿透、残影、冻结或损失真实表情就停止推广。没有人工判断时只报告技术结果。核对原速、真实转头与遮挡、发梢、非目标像素和透明度。记录配置与选择次数、返修、完整 CLI 等待和峰值内存。工具准备和机器等待不冒充创作者工时。保持生产代码和默认成本不变。

## 打开留出前锁定

| 角色 | A 与可让位源块 | B 与可让位源块 | 选版 |
| --- | --- | --- | --- |
| 庄园领主 | `2/2/1`，允许 `2/0/0`、`2/0/1` | `2/2/3`，允许 `2/0/0` | A |
| 维修工 | `2/4/0`，允许 `2/0/0`、`2/0/1` | `2/4/1`，允许 `2/0/0`、`2/0/1` | B |

来源由参考扫描和 Idle 首帧几何范围交叉确定。眼部为成对、较低的窄块，庄园领主另有同色的眉部，排除两处较高且横宽约两倍的块。承接只用参考中出现的脸部与鼻部肤色，排除落在头发上的建议。

庄园领主的 A 在待机有固定的眼点，行走全段保留。B 在行走仅四帧补点，AB 在第 11–13 帧多出第二点。A 也有风险，待机第 6–8、18–20 帧原样已有 B，单标 A 可能让两点相邻。维修工的 B 在待机和行走都能看到，AB 在待机间歇增加第二点，行走第 11–15 帧主点换侧。两人各选一次，均为试验选择，未作美术定稿。

## 留出结果

**停止推广固定单点选择。** 十段中五段单点和 AB 逐格完全相同。其余五段里有真实的取舍，尚无依据认定一次选择胜过直接 AB 或达到八段免返工。不调换选版，不把新增眼点数当成质量通过率。暂不开发成组选择界面。

每项是 24 帧中至少一格 RGBA 有差异的帧数。AB 表示两处都允许补色，实际可能只出现一个点。相同的成品不能归功于多做了一次选择。

| 动作 | 庄园领主 A 对原样 | A 对 AB | 维修工 B 对原样 | B 对 AB |
| --- | ---: | ---: | ---: | ---: |
| Run | 9 | 10 | 16 | 0 |
| Run_Left | 15 | 0 | 24 | 0 |
| Run_Right | 24 | 0 | 24 | 24 |
| Wave | 24 | 14 | 24 | 24 |
| Roll | 4 | 0 | 4 | 1 |

- **单点会漏掉仍可画的另一眼。** 庄园领主 Run 第 11、12、15、16、20–23 帧中，A 未采到或面积不够，AB 还能给 B 留一格。第 12 帧能看到原图和单点版都没有这个眼点。Run_Left 的 9 帧缺口则是 A 票数不足，换成 AB 也没解决。
- **双点授权也会换侧。** 庄园领主 Wave 第 6–19 帧，AB 从 A 切到 B 再回来。单点保持 A，却有贴发缘的风险。三版均有 `unsupported`，表示[无法可靠提出运动补偿](../ai-workflow.md)。保留该反例，空队列不代表画质合格。
- **斜视也可以稳定出现两个点。** 维修工 Run_Right 和 Wave 的 AB 每帧均画出两点。右跑第 12 帧两点一高一低。是否偏好这张脸需由人判断。两人的 Roll 均只有四帧单点改色，维修工 AB 在第 16 帧额外补了 A。翻滚中大量帧没有采到目标，不能延用上帧颜色。未对每帧遮挡做人工真值标注。

追加查了眼部两组顶点的几何中心。维修工待机时投影横距约 1.53 格，挥手约 1.52–1.53 格，两段都是 B 较近。AB 分别只有 18 和 24 帧双点，待机缺的六帧 A 都因面积被拒。该距离在拟合前计算，只是脸部朝向的一个线索，无法单独说明遮挡、头部俯仰和格内位置。先查采样起点的影响，暂缓按角度切换。

**复核与成本。** 两人各确认一对来源、选一次，没有按留出调参。按原时钟回放，在两人间反转版本顺序并隐藏标签，检查原尺寸、放大和逐帧对照。Playwright 检查留出各段播放时都经过全部 24 帧。这是 AI 技术复核，没有测得人工配置分钟数或真实返工率。原样与原库逐格相同，参考与七段包中相同配方的前两段一致。独立读回 960 个标注版帧次，867 处改色，报告外像素和全部透明度一致，清单与对应原版相同。

Node.js 22.23.5，依次执行独立 CLI 各一次。两人合计扫描 1.86 秒，参考四版 6.92 秒。两人七段包分别合计原样 4.31 秒、选版 5.88 秒、AB 6.03 秒。最高 RSS 161.56 MiB。准备四版的等待已经超过直接做两人七段 AB 的等待。该成本包含重复加载与写包，不能推算共享采样后的耗时。所有任务均无错误或排队项。

## 单点避让

只用已开放的两人 Idle、Walk，确认地图标注的避让思路能否由现有配方实现。假设在原选版之外，同时登记另一点但将其权重设为 1，就能在它已有表达时避免补点紧贴，又不会主动为它上色。庄园领主待机第 6–8、18–20 帧须与原图一致，其余 90 帧须与原选版完全一致。不得修改源、镜头、时钟和原试验，增加两次 CLI 参考重烘为限。任何额外变化都放弃此用法。这里只验已有机制，不再打开或重算留出。

**验证通过。** 每人重烘一个包含两段参考动作的包，合计 1.93 秒。庄园领主待机第 7 帧原来有 B，单标 A 后并成一横。加上权重 1 的 B 后，六帧只保留原有 B，其余 90 帧不变。原理见[相邻冲突检查](../../src/pipeline/render/details.js)，已在[无库夹具](../../tests/unit/details.test.js)固定顺序无关与未占位的行为。可单独使用[这条标注方法](../ai-workflow.md#细节权重)。避让仍可能让眼点换侧，不解决两眼均未表达、近色发缘和跨帧稳定问题。

## 复验

按[初始化说明](../init.md)准备资产库。下列脚本在新目录重放固定配方，已存在的包只读回。输出动作、与原样不同的帧数、与 AB 不同的帧数。七段包的前两段供交叉核对。原尺寸播放按各包 `game/actions.json` 的时间和矩形读 `atlas.png`。打开 `author/details.html` 可检查每项标注。此处固定了已做完的选择，不能当成新留出。

```sh
mkdir -p assets/runs
run=$(mktemp -d "$PWD/assets/runs/part-transfer-XXXXXX")
mkdir "$run/womgl-medieval" "$run/mengl-worker"
node --input-type=module - "$run" <<'JS'
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readActionSet, readActionData } from './tests/fixtures/read-action-set.js'
const read=f=>JSON.parse(readFileSync(f))
const library='assets/generated/public/library/'
const catalog=read(library+'index.json')
const cases=[
  ['womgl-medieval','A',['2/2/1','2/0/0','2/0/1'],['2/2/3','2/0/0']],
  ['mengl-worker','B',['2/4/0','2/0/0','2/0/1'],['2/4/1','2/0/0','2/0/1']]
]
let checked=0, edits=0
for(const [id,pick,A,B] of cases){
  const e=catalog.find(x=>x.id===id), {yaw,pitch}=e.framing, sourceHash=e.assetHash
  const lib=readActionData(read(library+id+'.json'),readFileSync(library+id+'.png'))
  const clips=['Idle','Walk','Run','Run_Left','Run_Right','Wave','Roll']
  const run=(phase,key)=>{
    const path=process.argv[2]+'/'+id+'/'+phase+'-'+key
    const actions=clips.slice(0,phase==='all'?7:2).map(clip=>({
      id:clip,clip,loop:e.clips.find(a=>a.name===clip).loop
    }))
    const job={source:'library:'+id,size:64,direction:{id:'main',yaw,pitch},
      framing:{...e.framing,size:64,sourceHash},actions}
    if(key==='scan') job.details='scan'
    else if(key!=='raw') job.details={sourceHash,pins:[...(key==='guard'?'AB':key)].map(k=>{
      const [detail,...over]=k==='A'?A:B
      return {detail,over,weight:key==='guard'&&k!==pick?1:21}
    })}
    if(!existsSync(path)) execFileSync(process.execPath,
      ['scripts/cli/spriteloom.js','project','-',path],{input:JSON.stringify(job)})
    const log=read(path+'/author/report.json'), game=readActionSet(path+'/game')
    assert.deepEqual([log.errors,log.queue],[[],[]])
    return {log,game}
  }
  const scan=run('scan','scan'), refs={}
  const px=(g,c,i)=>g.pixels(g.action(c).frames[i])
  for(const phase of ['refs','all']){
    const {log,game:raw}=run(phase,'raw')
    console.log(id,phase,log.warnings)
    for(const a of raw.manifest.actions) for(const [i,f] of a.frames.entries()){
      assert.deepEqual(raw.pixels(f),px(lib,a.id,i))
      if(phase==='refs')assert.deepEqual(raw.pixels(f),px(scan.game,a.id,i))
    }
    const packs={}
    for(const k of phase==='refs'?['A','B','AB']:[pick,'AB']){
      const {log:r,game}=run(phase,k)
      assert.deepEqual(game.manifest,raw.manifest)
      assert.deepEqual(r.warnings,log.warnings)
      packs[k]=game
      if(phase==='refs')refs[k]=game
      for(const d of r.details) for(const [i,list] of d.edits.entries()){
        const expected=px(raw,d.id,i)
        for(const change of list){
          const at=4*(64*change.y+change.x)
          assert.equal(expected[at+3],255)
          assert.equal('#'+expected.toString('hex',at,at+3),change.before)
          expected.write(change.after.slice(1),at,'hex')
          edits++
        }
        const actual=px(game,d.id,i)
        assert.deepEqual(actual,expected)
        if(phase==='all'&&refs[k].action(d.id))assert.deepEqual(actual,px(refs[k],d.id,i))
        checked++
      }
    }
    for(const a of raw.manifest.actions){
      const diff=g=>a.frames.filter(f=>!g.pixels(f).equals(packs[pick].pixels(f))).length
      console.log(a.id,diff(raw),diff(packs.AB))
    }
  }
  const guard=run('refs','guard')
  assert.deepEqual(guard.game.manifest,refs[pick].manifest)
  for(const d of guard.log.details)for(const [i,list] of d.edits.entries()){
    const skip=id==='womgl-medieval'&&d.id==='Idle'&&[6,7,8,18,19,20].includes(i+1)
    assert.ok(list.every(x=>x.detail===(pick==='A'?A:B)[0]))
    const actual=px(guard.game,d.id,i)
    assert.deepEqual(actual,px(skip?scan.game:refs[pick],d.id,i))
    assert.equal(!actual.equals(px(refs[pick],d.id,i)),skip)
  }
}
console.log({checked,edits})
JS
```

复核维修工的眼距。两个已确认的纯色源块按去重顶点索引取均值，用原相机投影。横向标准化设备坐标差乘画布半宽即为格数。深度较小的一侧更近。

```sh
node --input-type=module - "$run" <<'JS'
import {readFileSync as read} from 'node:fs'
import {Vector3} from 'three'
import assert from 'node:assert/strict'
import {resolveInput} from './scripts/cli/sources.js'
import {makeScene} from './src/bake.js'
import {captureGeometry} from './src/inputs/cache.js'
const dir=process.argv[2], id='mengl-worker', pins={A:'2/4/0',B:'2/4/1'}
const {actions}=JSON.parse(read(dir+'/'+id+'/all-raw/author/report.json'))
for(const {id:clip,loop,plan} of actions.filter(x=>['Idle','Wave'].includes(x.id))){
  const {options}=await resolveInput({source:'library:'+id,clip},process.cwd())
  const w=await makeScene({...options,frames:24,size:64,details:'scan',loop})
  assert.deepEqual(w.timeline.sourceSeconds,plan.sourceSeconds)
  const c=captureGeometry(w,24), tags=new Map()
  for(const {index,batches,start:off} of c.layouts)for(const {start,count,source} of batches)
   for(let i=start;i<start+count;i+=3){
    const key=source.tag(i)
    if(!tags.has(key))tags.set(key,new Set())
    for(let j=0;j<3;j++)tags.get(key).add((index?index[i+j]:i+j)+off)
   }
  const eye=(side,p)=>{
   const indices=tags.get(pins[side]), v=new Vector3()
   for (const i of indices)v.add(new Vector3().fromArray(p,i*3))
   return v.divideScalar(indices.size).project(w.camera)
  }
  const spans=c.positions.map(p=>eye('A',p).sub(eye('B',p)))
  const width=spans.map(v=>v.x*32)
  const range=a=>[Math.min(...a),Math.max(...a)].map(x=>x.toFixed(2)).join('–')
  const depth=spans.map(v=>v.z<0?'A':'B').join('')
  console.log(clip,range(width),depth)
}
JS
```
