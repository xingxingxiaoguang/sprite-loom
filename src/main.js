import { burstActions, burstFrames } from './fixtures/pulse.js'
import { applyReview, selected } from './review.js'
import { reviewBundle } from './sheets.js'
import {
  createIcons,
  Library,
  CircleHelp,
  Upload,
  Download,
  ChevronDown,
  FolderArchive,
  Grid2x2,
  Image,
  Boxes,
  Scan,
  ScanLine,
  Blend,
  Maximize,
  Minimize,
  Film,
  SkipBack,
  SkipForward,
  Pause,
  Play,
  Repeat,
  SlidersHorizontal,
  RotateCcw,
  Move,
  Layers,
  SquareDashed,
  X,
} from 'lucide'
import { zipSync, strToU8 } from 'fflate'
import { libraryPanel } from './library.js'
document.querySelector('link[rel="icon"]').href =
  'data:image/svg+xml,' + encodeURIComponent(document.querySelector('.brand svg').outerHTML)

const icons = {
  Library,
  CircleHelp,
  Upload,
  Download,
  ChevronDown,
  FolderArchive,
  Grid2x2,
  Image,
  Boxes,
  Scan,
  ScanLine,
  Blend,
  Maximize,
  Minimize,
  Film,
  SkipBack,
  SkipForward,
  Pause,
  Play,
  Repeat,
  SlidersHorizontal,
  RotateCcw,
  Move,
  Layers,
  SquareDashed,
  X,
}
let libraryEntry = null,
  requestedTake = 0
const $ = (id) => document.getElementById(id)
function icon(id, name) {
  $(id).innerHTML = '<i data-lucide="' + name + '"></i>'
  createIcons({ icons })
}
createIcons({ icons })
const sizes = document.querySelectorAll('[data-size]')
let size = 64,
  frame = 0,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches,
  loop = true
const names = {
  a: '顶点回放',
  b1: '全帧拟合',
  b2: '短时形变保护',
  b24: '形变帧补偿',
  b25: '多次形变补偿',
  c: '层级与时序',
}

const method = (key) => (key === 'b25' ? 'B2.5' : key === 'b24' ? 'B2.4' : key.toUpperCase())
const decisions = new Map()
let activeEvent = 0
const tones = [
  0xff9adb55, 0xff3394ff, 0xffee9a96, 0xff7166fd, 0xffabedc0, 0xffdbabfc, 0xff74dfff, 0xffefa44c, 0xfff970e6,
]
let pair = $('pair').value.split(',')
let lock = true,
  diff = false,
  clip,
  worker,
  file,
  timeout,
  toastTimer,
  config,
  lastTime = 0,
  background = 0
const pad = (v) => String(v).padStart(2, '0')
function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4500)
}
function playback(v) {
  playing = v
  lastTime = performance.now()
  icon('play', v ? 'pause' : 'play')
  $('play').setAttribute('aria-label', v ? '暂停播放' : '播放')
}
function setSize(n) {
  size = n
  sizes.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.size === n)))
}
function resize() {
  if (!clip) return
  const pane = $('before').parentElement,
    n = clip.n
  const limit = Math.min(pane.clientWidth * 0.98, pane.clientHeight - 46)
  const ratio = devicePixelRatio || 1
  const scale = Math.max(1, Math.floor((limit * ratio) / n))
  for (const c of [$('before'), $('after')]) c.style.width = (n * scale) / ratio + 'px'
}
new ResizeObserver(resize).observe($('stage'))
function blit(c, f, n, mark = false, dx = 0, dy = 0, regions = false) {
  if (c.width !== n) c.width = c.height = n
  const g = c.getContext('2d')
  let data = f.pixels
  if (mark || regions) data = data.slice()
  if (regions)
    f.labels.forEach((id, k) => {
      if (id && data[k] && data[k] !== 0xff251827)
        data[k] =
          id === f.unassigned || id > (f.groupCount ?? clip.groups)
            ? 0xff7f7d78
            : tones[(id - 1) % tones.length]
    })
  if (mark) {
    const changes = clip.diagnostic ? f.visorDiff : f.diff
    changes.forEach((v, k) => {
      if (v) data[k] = 0xff9d46ff
    })
  }
  if (dx || dy) g.clearRect(0, 0, n, n)
  g.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), n, n), -dx, -dy)
}
function show() {
  if (!clip) return
  const { T, n } = clip
  const offsets = clip.diagnostic?.offsets ?? clip.offsets
  const { x, y } = lock ? offsets[frame] : { x: 0, y: 0 }
  blit($('before'), clip[pair[0]].frames[frame], n, diff, x, y, $('regions').checked)
  blit($('after'), clip[pair[1]].frames[frame], n, diff, x, y, $('regions').checked)
  $('counter').textContent = pad(frame + 1) + ' / ' + T
  const strip = $('strip')
  strip.setAttribute('aria-valuenow', frame + 1)
  const count = strip.childElementCount - 1
  const index = Math.floor((frame * count) / T)
  strip.querySelector('.selected')?.classList.remove('selected')
  strip.children[index].classList.add('selected')
  $('head').style.left = ((frame + 0.5) / T) * 100 + '%'
}
function drawFilm() {
  const { T, n } = clip,
    b = clip[pair[1]]
  const strip = $('strip')
  const count = Math.min(24, T)
  const protectedIndices = protectedFrames()
  strip.replaceChildren()
  strip.setAttribute('aria-valuemax', T)
  for (let i = 0; i < count; i++) {
    const div = document.createElement('div'),
      c = document.createElement('canvas')
    div.className = 'cell'
    const markers = protectedIndices.filter((t) => Math.floor((t * count) / T) === i)
    if (markers.length) {
      div.classList.add('protected')
      div.title = '形变片段 · 第 ' + markers.map((t) => t + 1).join('、') + ' 帧'
    }
    div.append(c)
    blit(c, b.frames[markers[0] ?? Math.ceil((i * T) / count)], n)
    strip.append(div)
  }
  const head = document.createElement('div')
  head.id = 'head'
  strip.append(head)
  blit($('thumb'), b.frames[0], n)
  resize()
  show()
}
function animate(time) {
  if (playing && clip && !document.hidden && !$('guide').open && !$('library').open) {
    const delta = 1000 / +$('fps').value
    if (time - lastTime >= delta) {
      lastTime = time - ((time - lastTime) % delta)
      if (frame === clip.T - 1 && !loop) playback(false)
      else {
        frame = (frame + 1) % clip.T
        show()
      }
    }
  }
  requestAnimationFrame(animate)
}
function settings() {
  return {
    compare: true,
    ...($('model').value === 'glb' && $('action').value === 'motion'
      ? {
          clipIndex: requestedTake,
          ...(libraryEntry && $('sharedView').checked ? { framing: libraryEntry.framing } : {}),
        }
      : {}),
    model: $('model').value,
    action: $('action').value,
    frames: +$('frames').value,
    size,
    compensate: $('compensate').checked,
    optimize: $('optimize').checked,
    strength: +$('strength').value,
    outline: $('outline').checked,
  }
}
function updateControls() {
  for (const option of document.querySelectorAll('[data-stress]')) {
    const stress = (option.dataset.stress || 'sprout') === $('model').value
    if (burstActions.includes(option.value)) {
      const frames = +$('frames').value
      const count = burstFrames(option.value, frames).length
      const first = Math.ceil(Math.floor(frames / 4) / 2)
      option.textContent =
        (option.value.startsWith('hold') ? '连续 · ' + count : '两段 · ' + first + '+' + (count - first)) +
        ' 帧'
    }
    if (!stress && option.selected) $('action').value = 'motion'
    option.disabled = option.hidden = !stress
  }
  const inMotion = $('model').value === 'glb' && $('action').value === 'motion'
  $('clipField').hidden = !inMotion || $('take').options.length < 2
  $('viewField').hidden = !inMotion || !libraryEntry
  const k = $('strength').value + '%'
  $('power').textContent = k
  $('strength').style.setProperty('--val', k)
  $('strength').disabled = !$('optimize').checked
  $('weight').classList.toggle('disabled', !$('optimize').checked)
  $('action').options[0].textContent = {
    sprout: '行走循环',
    morph: '形态键弹跳',
    airship: '巡航循环',
    glb: '内置动画',
  }[$('model').value]
}
function schedule(delay = 20) {
  updateControls()
  clearTimeout(timeout)
  worker?.terminate()
  $('save').disabled = true
  menu(false)
  $('status').textContent = '正在烘焙'
  $('summary').textContent = '分析顶点轨迹和覆盖率…'
  $('time').textContent = ''
  $('busy').textContent = '正在烘焙…'
  $('busy').hidden = false
  document.body.classList.add('busy')
  timeout = setTimeout(start, delay)
}
function start() {
  const next = settings()
  const task = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker = task
  function finish() {
    task.terminate()
    $('busy').hidden = true
    document.body.classList.remove('busy')
  }
  function fail(message) {
    if (worker !== task) return
    finish()
    $('status').textContent = '烘焙未完成'
    $('summary').textContent = '请调整设置或切换模型'
    toast(message)
    if (next.model === 'glb') {
      $('model').value = 'sprout'
      $('action').value = 'motion'
      schedule()
    }
  }
  task.onerror = (e) => fail(e.message || '烘焙线程未能启动')
  task.onmessage = ({ data }) => {
    if (worker !== task) return
    if (data.error) return fail(data.error)
    if (data.progress) {
      $('busy').textContent = '正在烘焙 ' + Math.round(data.progress * 100) + '%'
      return
    }
    finish()
    const { result: r, elapsed } = data
    frame =
      clip && next.model === config.model && next.action === config.action
        ? Math.floor((frame * r.T) / clip.T)
        : 0
    const same = r.review && r.review.signature === clip?.review?.signature
    const changedInput =
      clip &&
      (config.model !== next.model || config.action !== next.action || config.clipIndex !== next.clipIndex)
    if (changedInput) frame = 0
    const previousSpeed = $('fps').selectedOptions[0]
    const native = $('fps').querySelector('[data-native]')
    const nativeSpeed = !native || native.selected
    native?.remove()
    if (next.model === 'glb') {
      $('take').replaceChildren(
        ...r.clips.map(
          (name, i) => new Option(libraryEntry ? libraryEntry.clips[i].label + ' · ' + name : name, i),
        ),
      )
      $('take').value = String(requestedTake)
      if (r.duration > 0 && next.action === 'motion') {
        const option = new Option('原速', String(r.T / r.duration))
        option.dataset.native = 'true'
        option.title = r.duration.toFixed(2) + ' 秒 / ' + (r.T / r.duration).toFixed(1) + ' FPS'
        $('fps').prepend(option)
        if (nativeSpeed) option.selected = true
        else previousSpeed.selected = true
      }
    }
    if (native && nativeSpeed && !$('fps').querySelector('[data-native]')) $('fps').value = '12'
    updateControls()
    clip = r
    config = next
    if (r.review) {
      const saved = decisions.get(r.review.signature)
      if (saved) applyReview(r, saved)
      if (!same)
        activeEvent = Math.max(
          0,
          r.review.events.findIndex((e) => e.status === 'review'),
        )
    }
    const hits = protectedFrames()
    $('locateB2').textContent =
      '定位形变帧  ·  ' +
      (hits.length <= 3 ? hits.map((t) => pad(t + 1)).join(' / ') : '共 ' + hits.length + ' 帧')
    $('memory').textContent = (r.bytes / 1048576).toFixed(1) + ' MiB'
    $('status').textContent = '烘焙完成'
    $('time').textContent = elapsed + ' ms'
    $('summary').textContent =
      r.n + ' × ' + r.n + ' px · ' + r.T + ' 帧 · ' + r.vertices.toLocaleString() + ' 顶点'
    if (next.model === 'glb' && r.duration && next.action === 'motion')
      $('summary').textContent += ' · ' + r.duration.toFixed(2) + ' s'
    $('summary').dataset.base = $('summary').textContent
    if (next.model === 'glb' && !r.clip) $('action').options[0].textContent = '静态平移'
    $('save').disabled = false
    let view = $('pair').value
    if (changedInput && ['b24,b25', 'b2,b25'].includes(view))
      view = loopReview() || ['hold6', 'split6'].includes(next.action) ? 'b24,b25' : 'b2,b25'
    choose(view)
  }
  task.postMessage({ ...next, file: next.model === 'glb' ? file : undefined })
}
function loopReview() {
  return clip?.review?.scope === 'loop'
}
function navigation() {
  return loopReview() ? clip.review.events[0].runs : clip.review.events
}
function decisionIndex() {
  return loopReview() ? 0 : activeEvent
}
function protectedFrames() {
  if (loopReview()) return clip.recovery.detected
  return clip?.recovery.reason === 'isolated' ? clip.recovery.detected : []
}
$('locateB2').onclick = () => {
  const hits = protectedFrames()
  if (!hits.length) return
  playback(false)
  frame = hits.find((i) => i > frame) ?? hits[0]
  show()
}
function reviewPanel() {
  const whole = loopReview()
  const latest = pair.includes('b25')
  const showReview = !!clip.review && (latest || (!whole && pair.includes('b24')))
  const applied = whole && latest && selected(clip.review.events[0])
  const stats = applied ? clip.bursts : clip.recovery
  const label = applied ? 'B2.5' : 'B2'
  const percent = (v) => (100 * v).toFixed(1) + '%'
  $('groupLabel').textContent = '刚性分组 B1 → ' + label
  $('coverageLabel').textContent = '补偿占比 B1 → ' + label
  $('groups').textContent = clip.groups + ' → ' + stats.groups
  $('coverage').textContent = percent(clip.coverage) + ' → ' + percent(stats.coverage)
  $('review').hidden = !showReview
  $('locateB2').hidden = showReview || !protectedFrames().length
  $('fallback').hidden = showReview || clip.recovery.reason === 'isolated'
  const why = { insufficient: '正常帧未过半', unfitted: '未找到可靠运动组', identical: '候选与原图一致' }
  $('fallback').textContent = latest
    ? (why[clip.bursts.reason] ?? '未检出短时形变') + ' · B2.5 沿用 B2.4'
    : (clip.recovery.reason === 'sustained' ? '形变占比过高' : '未检出短时形变') + ' · B2 沿用 B1'
  if (!showReview) return
  const events = navigation()
  const current = clip.review.events[decisionIndex()]
  const previous = whole ? 'B2.4' : 'B2'
  $('reviewTitle').textContent = whole ? '整段复核' : '片段复核'
  $('revert').dataset.choice = whole ? 'b24' : 'b2'
  $('revert').textContent = '保留 ' + previous
  $('reviewNote').hidden = !whole
  if (whole) {
    const total = current.frames.length
    const kept = total - current.correctedFrames.length
    $('reviewNote').textContent =
      kept === total
        ? '候选仅重算正常帧，形变帧保留原图。'
        : kept
          ? '候选保留 ' + kept + ' 张形变原图，选择作用于整段。'
          : events.length + ' 段形变，共 ' + total + ' 帧。选择作用于整段动画。'
  }
  $('event').replaceChildren(
    ...events.map((event, i) => {
      const frames = event.frames
      const range = pad(frames[0]) + (frames.length > 1 ? ' → ' + pad(frames.at(-1)) : '')
      const pending = !whole && event.status === 'review' && event.choice === 'auto'
      return new Option((pending ? '待复核 · ' : '第 ') + range + ' 帧', i)
    }),
  )
  $('event').value = activeEvent
  const pending = current.status === 'review' && current.choice === 'auto'
  const state = $('reviewState')
  state.textContent =
    current.status === 'unavailable'
      ? '依据不足 · 沿用 B2'
      : pending
        ? '待复核 · 沿用 ' + previous
        : (current.choice === 'auto' ? '自动' : '已选') + ' · ' + (selected(current) ? '候选' : previous)
  state.classList.toggle('pending', pending)
  state.title = current.evidence
    .map(
      (e) =>
        '第 ' +
        e.frame +
        ' 帧 · 组 ' +
        e.group +
        ' · 一致顶点 ' +
        (e.fraction * 100).toFixed(0) +
        '% · 残差中位数 ' +
        e.scatter.toFixed(3) +
        ' px',
    )
    .join('\n')
  for (const b of document.querySelectorAll('[data-choice]')) {
    b.setAttribute('aria-pressed', String(b.dataset.choice === current.choice))
    b.disabled = b.dataset.choice === 'candidate' && current.status === 'unavailable'
  }
}
function locateEvent(advance = false) {
  const frames = navigation()[activeEvent].frames
  playback(false)
  frame = frames[advance ? (frames.indexOf(frame + 1) + 1) % frames.length : 0] - 1
  show()
}
$('event').onchange = () => {
  activeEvent = Number($('event').value)
  reviewPanel()
  locateEvent()
}
$('locate').onclick = () => locateEvent(true)
function useRecipe(recipe) {
  applyReview(clip, recipe)
  decisions.set(clip.review.signature, clip.review)
  choose(loopReview() ? 'b24,b25' : pair.includes('b25') ? 'b2,b25' : 'b2,b24')
  locateEvent()
}
for (const button of document.querySelectorAll('[data-choice]')) {
  button.onclick = () => {
    const recipe = structuredClone(clip.review)
    recipe.events[decisionIndex()].choice = button.dataset.choice
    useRecipe(recipe)
  }
}
$('pack').onclick = async () => {
  const current = clip
  try {
    const blob = await reviewBundle(current)
    saveFile(blob, 'review-' + current.review.signature.slice(0, 10) + '.zip')
  } catch {
    toast('导出复核包失败')
  }
}
$('importReview').onclick = () => $('reviewFile').click()
$('reviewFile').onchange = async () => {
  const f = $('reviewFile').files[0]
  $('reviewFile').value = ''
  if (!f) return
  if (f.size > 2 * 1024 * 1024) return toast('请选择 2 MiB 以内的 review.json')
  try {
    const recipe = JSON.parse(await f.text())
    useRecipe(recipe)
    toast('已按复核决定更新 ' + method(pair[1]))
  } catch (error) {
    toast(error instanceof SyntaxError ? '无法读取复核 JSON' : error.message)
  }
}
function choose(value) {
  $('pair').value = value
  const mode = value.split(',')
  pair = mode
  $('control').hidden = !mode.includes('c')
  $('analysis').hidden = mode.includes('c')
  $('destination').textContent = method(mode[1])
  document.querySelectorAll('.name').forEach((node, i) => {
    const key = mode[i],
      label = node.querySelector('b')
    label.textContent = method(key)
    label.dataset.role = key
    node.querySelector('span').textContent = names[key]
    node.nextElementSibling.setAttribute('aria-label', names[key])
  })
  if (!clip) return
  $('summary').textContent =
    $('summary').dataset.base + (mode.some((key) => clip[key].clipped) ? ' · 触及画布边缘' : '')
  reviewPanel()
  const visor = !!clip.diagnostic
  const [left, right] = mode.map((k, i) => {
    const metric = clip[k].visor ?? clip[k]
    const out = $(i ? 'mb' : 'ma')
    out.textContent = metric.mean.toFixed(visor ? 2 : 1)
    const row = out.parentElement
    row.querySelector('span').textContent = visor ? '面罩变化' : '剪影变化'
    row.querySelector('em')?.remove()
    row.title = ''
    if (visor) {
      const label = document.createElement('em')
      label.textContent = '正常帧 ' + metric.normal.toFixed(2)
      row.title =
        '按已知位移对齐面罩 RGBA，正常帧切换 ' +
        metric.pairs +
        ' 对，平均变化 ' +
        metric.normal.toFixed(2) +
        ' px'
      row.querySelector('small').after(label)
    }
    return metric.mean
  })
  $('diff').title = '粉色标出与上一帧不同的' + (visor ? '面罩 RGBA' : '剪影') + '像素'
  const delta = right - left
  const pct = left ? Math.abs(delta / left) * 100 : Infinity
  const change = pct > 150 ? Math.abs(delta).toFixed(2) + ' px' : pct.toFixed(1) + '%'
  $('gain').classList.toggle('up', delta > 0)
  $('gain').textContent = delta === 0 ? '持平' : (delta < 0 ? '↓ ' : '↑ ') + change
  $('gain').title = '右侧相对左侧的平均变化，包含真实形变'
  drawFilm()
}
$('pair').onchange = () => choose($('pair').value)
$('regions').onchange = show
function step(v) {
  if (!clip) return
  playback(false)
  frame = (frame + clip.T + v) % clip.T
  show()
}
$('prev').onclick = () => step(-1)
$('next').onclick = () => step(1)
$('play').onclick = () => {
  if (!playing && !loop && frame === clip?.T - 1) {
    frame = 0
    show()
  }
  playback(!playing)
}
$('loop').onclick = () => {
  $('loop').setAttribute('aria-pressed', String((loop = !loop)))
}
$('lock').onclick = () => {
  $('lock').setAttribute('aria-pressed', String((lock = !lock)))
  show()
}
$('diff').onclick = () => {
  $('diff').setAttribute('aria-pressed', String((diff = !diff)))
  show()
}
$('back').onclick = () => {
  background = (background + 1) % 3
  $('stage').className = ['grid-bg', 'light', 'dark'][background]
}
$('full').onclick = () => {
  const focus = document.body.classList.toggle('focus')
  icon('full', focus ? 'minimize' : 'maximize')
  $('full').title = focus ? '退出放大 (Esc)' : '放大预览'
  $('full').setAttribute('aria-label', $('full').title)
}
$('help').onclick = () => $('guide').showModal()
$('close').onclick = () => $('guide').close()
$('guide').onclick = (e) => {
  if (e.target === $('guide')) $('guide').close()
}
document.addEventListener('keydown', (e) => {
  if ($('library').open || $('guide').open || e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === 'Escape') {
    if (!$('menu').hidden) menu(false)
    else if (document.body.classList.contains('focus')) $('full').click()
  }
  if (['SELECT', 'INPUT'].includes(e.target.tagName)) return
  if (
    e.code === 'Space' &&
    (e.target.tagName !== 'BUTTON' || ['next', 'prev', 'diff', 'lock'].includes(e.target.id))
  ) {
    e.preventDefault()
    $('play').click()
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    step(e.key === 'ArrowLeft' ? -1 : 1)
  }
})
function seek(e) {
  if (!clip) return
  const rect = $('strip').getBoundingClientRect()
  frame = Math.max(0, Math.min(clip.T - 1, Math.floor(((e.clientX - rect.left) / rect.width) * clip.T)))
  show()
}
$('strip').onpointerdown = (e) => {
  $('strip').setPointerCapture(e.pointerId)
  playback(false)
  seek(e)
}
$('strip').onpointermove = (e) => {
  if ($('strip').hasPointerCapture(e.pointerId)) seek(e)
}
sizes.forEach(
  (b) =>
    (b.onclick = () => {
      setSize(+b.dataset.size)
      schedule()
    }),
)
$('take').onchange = () => {
  requestedTake = Number($('take').value)
  schedule()
}
for (const id of ['model', 'action', 'frames', 'compensate', 'optimize', 'outline', 'sharedView']) {
  $(id).onchange = () => schedule()
}
$('strength').oninput = () => schedule(170)
$('reset').onclick = () => {
  setSize(64)
  $('model').value = 'sprout'
  $('action').value = 'bursts'
  $('frames').value = '24'
  $('regions').checked = false
  decisions.clear()
  choose('b24,b25')
  if (diff) $('diff').click()
  if (!lock) $('lock').click()
  $('outline').checked = false
  for (const key of ['compensate', 'optimize']) $(key).checked = true
  $('strength').value = '60'
  schedule()
}
function install(buffer, name, entry = null, index = 0) {
  file = buffer
  libraryEntry = entry
  requestedTake = index
  $('take').replaceChildren()
  $('sharedView').checked = true
  document.querySelector('option[value="glb"]')?.remove()
  $('model').add(new Option(name, 'glb'))
  $('model').value = 'glb'
  $('action').value = 'motion'
  $('fps').querySelector('[data-native]')?.remove()
  if (entry) {
    setSize(64)
    $('frames').value = '24'
    $('outline').checked = false
    $('regions').checked = false
    if (lock) $('lock').click()
    if (diff) $('diff').click()
    choose('a,b25')
  }
  frame = 0
  schedule()
}
async function load(f) {
  if (!f) return
  if (!/\.glb$/i.test(f.name) || f.size > 24 * 1024 * 1024) return toast('请选择 24 MB 以内的 GLB 文件')
  try {
    const buffer = await f.arrayBuffer()
    if (new DataView(buffer).getUint32(0, true) !== 0x46546c67) throw new Error()
    install(buffer, f.name)
  } catch {
    toast('文件无法读取，请检查 GLB 格式')
  }
}
$('load').onclick = () => $('file').click()
$('file').onchange = () => {
  load($('file').files[0])
  $('file').value = ''
}
document.ondragover = (e) => e.preventDefault()
document.ondrop = (e) => {
  e.preventDefault()
  load(e.dataTransfer.files[0])
}
function menu(open) {
  $('menu').hidden = !open
  $('save').setAttribute('aria-expanded', String(open))
}
$('save').onclick = () => menu($('menu').hidden)
document.addEventListener('click', (e) => {
  if (!e.target.closest('.export')) menu(false)
})
const png = (c) =>
  new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('编码失败'))), 'image/png'),
  )
async function download(mode) {
  menu(false)
  const { n, T } = clip,
    b = clip[pair[1]],
    meta = {
      model: config.model,
      action: config.action,
      frames: T,
      size: n,
      outline: config.outline,
      method: method(pair[1]),
      fps: +$('fps').value,
    }
  if (config.model === 'glb') {
    meta.asset = libraryEntry?.id ?? $('model').selectedOptions[0].textContent
    if (libraryEntry) meta.assetHash = libraryEntry.assetHash
    if (config.action === 'motion' && clip.clip) {
      meta.clip = clip.clip
      meta.clipIndex = config.clipIndex
      meta.duration = clip.duration
      meta.framing = config.framing ?? clip.auto
      meta.sharedView = !!config.framing
      if (libraryEntry) meta.loop = libraryEntry.clips[config.clipIndex].loop
    }
  }
  if (meta.method.startsWith('B')) {
    const latest = meta.method === 'B2.5'
    const review = latest || (meta.method === 'B2.4' && !loopReview()) ? clip.review : null
    const extension = latest && loopReview() && selected(review.events[0])
    const stats = extension ? clip.bursts : meta.method === 'B1' ? clip : clip.recovery
    Object.assign(meta, { compensate: true, optimize: false, groups: stats.groups, coverage: stats.coverage })
    if (meta.method !== 'B1') meta.recovery = extension ? 'refit' : clip.recovery.reason
    if (meta.method === 'B2')
      meta.protectedFramesOneBased =
        clip.recovery.reason === 'isolated' ? protectedFrames().map((t) => t + 1) : []
    if (latest || meta.method === 'B2.4') {
      meta.correctedFramesOneBased =
        review?.events.filter(selected).flatMap((event) => event.correctedFrames ?? event.frames) ?? []
      if (review) meta.review = 'review.json'
      if (latest) Object.assign(meta, { bursts: clip.bursts.reason, refitLoop: !!extension })
    }
  } else
    Object.assign(meta, {
      compensate: config.compensate,
      optimize: config.optimize,
      strength: config.strength,
    })
  const sourceName = meta.asset?.replace(/[^a-zA-Z0-9_一-龥-]+/gu, '-').slice(0, 72) || meta.model
  const actionName =
    meta.clipIndex === undefined
      ? meta.action
      : pad(meta.clipIndex + 1) +
        '-' +
        String(meta.clip)
          .replace(/[^a-zA-Z0-9_一-龥-]+/gu, '-')
          .slice(0, 50)
  const name = sourceName + '-' + actionName + '-' + n + '-' + meta.method
  const c = document.createElement('canvas')
  const k = frame
  let blob, filename
  if (mode === 'zip') {
    const files = { 'settings.json': strToU8(JSON.stringify(meta, null, 2)) }
    if (meta.review) files[meta.review] = strToU8(JSON.stringify(clip.review, null, 2))
    for (let i = 0; i < T; i++) {
      blit(c, b.frames[i], n)
      files['frame-' + pad(i + 1) + '.png'] = new Uint8Array(await (await png(c)).arrayBuffer())
    }
    blob = new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
    filename = name + '.zip'
  } else if (mode === 'sheet') {
    const cols = Math.ceil(Math.sqrt(T)),
      rows = Math.ceil(T / cols)
    c.width = cols * n
    c.height = rows * n
    const g = c.getContext('2d')
    b.frames.forEach((f, i) =>
      g.putImageData(
        new ImageData(new Uint8ClampedArray(f.pixels.buffer), n, n),
        (i % cols) * n,
        Math.floor(i / cols) * n,
      ),
    )
    blob = await png(c)
    filename = name + '-' + cols + 'x' + rows + '.png'
  } else {
    blit(c, b.frames[k], n)
    blob = await png(c)
    filename = name + '-' + pad(k + 1) + '.png'
  }
  saveFile(blob, filename)
}
function saveFile(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
document
  .querySelectorAll('[data-out]')
  .forEach((b) => (b.onclick = () => download(b.dataset.out).catch(() => toast('导出失败，请重试'))))
libraryPanel({ install, save: saveFile })
playback(playing)
schedule(0)
requestAnimationFrame(animate)
