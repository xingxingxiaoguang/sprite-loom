import { $, icon } from './dom.js'
import { pad } from '../delivery/images.js'
const tones = [
  0xff9adb55, 0xff3394ff, 0xffee9a96, 0xff7166fd, 0xffabedc0, 0xffdbabfc, 0xff74dfff, 0xffefa44c, 0xfff970e6,
]

export function createPreview() {
  let clip,
    reference,
    frame = 0
  let diff = false,
    lock = true,
    regions = false,
    background = 0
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
      const changes = clip.diagnostic ? f.regionDiff : f.diff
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
    blit($('before'), reference.frames[frame], n, diff, x, y, regions)
    blit($('after'), clip.stable.frames[frame], n, diff, x, y, regions)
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
      output = clip.stable
    const strip = $('strip')
    const count = Math.min(24, T)
    const protectedIndices = clip.recovery.detected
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
      blit(c, output.frames[markers[0] ?? Math.ceil((i * T) / count)], n)
      strip.append(div)
    }
    const head = document.createElement('div')
    head.id = 'head'
    strip.append(head)
    blit($('thumb'), output.frames[0], n)
    resize()
    show()
  }
  $('regions').onclick = () => {
    regions = !regions
    $('regions').setAttribute('aria-pressed', String(regions))
    show()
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

  function refresh(result, comparison, current) {
    clip = result
    reference = comparison
    frame = current
    $('summary').textContent = $('summary').dataset.base + (clip.stable.clipped ? ' · 触及画布边缘' : '')
    const local = !!clip.diagnostic
    const [left, right] = [reference, clip.stable].map((stream, i) => {
      const metric = stream.region ?? stream
      const out = $(i ? 'mb' : 'ma')
      out.textContent = metric.mean.toFixed(local ? 2 : 1)
      const row = out.parentElement
      row.querySelector('span').textContent = local ? clip.diagnostic.label + '变化' : '剪影变化'
      row.querySelector('em')?.remove()
      row.title = '按 ' + stream.pairs + ' 对相邻帧计算'
      if (local) {
        const label = document.createElement('em')
        label.textContent = '正常帧 ' + (metric.normal?.toFixed(2) ?? '—')
        row.title =
          '按已知位移对齐' +
          clip.diagnostic.label +
          ' RGBA，正常帧切换 ' +
          metric.pairs +
          ' 对，平均变化 ' +
          (metric.normal?.toFixed(2) ?? '—') +
          ' px'
        row.querySelector('small').after(label)
      }
      return metric.mean
    })
    $('diff').title =
      (clip.timeline.loop ? '含首尾接缝。' : '仅比较段内相邻帧。') +
      '粉色标出与上一帧不同的' +
      (local ? clip.diagnostic.label + ' RGBA' : '剪影') +
      '像素'
    const delta = right - left
    const pct = left ? Math.abs(delta / left) * 100 : Infinity
    const change = pct > 150 ? Math.abs(delta).toFixed(2) + ' px' : pct.toFixed(1) + '%'
    $('gain').classList.toggle('up', delta > 0)
    $('gain').textContent = delta === 0 ? '持平' : (delta < 0 ? '↓ ' : '↑ ') + change
    $('gain').title = '右侧相对左侧的平均变化，包含真实形变'
    drawFilm()
  }

  function reset(fixed) {
    regions = false
    diff = false
    lock = fixed
    for (const [id, value] of Object.entries({ regions, lock, diff }))
      $(id).setAttribute('aria-pressed', String(value))
  }
  return {
    refresh,
    reset,
    showAt(index) {
      frame = index
      show()
    },
  }
}
