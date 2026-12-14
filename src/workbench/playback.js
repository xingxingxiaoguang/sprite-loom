import { $, icon } from './dom.js'
import { frameRate } from '../timing.js'

export function createPlayback(showAt) {
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches,
    loop = true
  let frame = 0,
    count = 0,
    lastTime = 0
  const show = () => showAt(frame)
  function playback(v) {
    playing = v
    lastTime = performance.now()
    icon('play', v ? 'pause' : 'play')
    $('play').setAttribute('aria-label', v ? '暂停播放' : '播放')
  }
  function animate(time) {
    if (playing && count && !document.hidden && !$('guide').open && !$('library').open) {
      const delta = 1000 / +$('fps').value
      if (time - lastTime >= delta) {
        lastTime = time - ((time - lastTime) % delta)
        if (frame === count - 1 && !loop) playback(false)
        else {
          frame = (frame + 1) % count
          show()
        }
      }
    }
    requestAnimationFrame(animate)
  }
  function step(v) {
    if (!count) return
    playback(false)
    frame = (frame + count + v) % count
    show()
  }
  $('prev').onclick = () => step(-1)
  $('next').onclick = () => step(1)
  $('play').onclick = () => {
    if (!playing && !loop && frame === count - 1) {
      frame = 0
      show()
    }
    playback(!playing)
  }
  $('loop').onclick = () => {
    $('loop').setAttribute('aria-pressed', String((loop = !loop)))
  }
  document.addEventListener('keydown', (e) => {
    if ($('library').open || $('guide').open || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape') {
      if (!$('menu').hidden) $('save').click()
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
    if (!count) return
    const rect = $('strip').getBoundingClientRect()
    frame = Math.max(0, Math.min(count - 1, Math.floor(((e.clientX - rect.left) / rect.width) * count)))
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

  function load(r, next, changedInput) {
    frame = changedInput || !count ? 0 : Math.floor((frame * r.T) / count)
    count = r.T
    const previousSpeed = $('fps').selectedOptions[0]
    const native = $('fps').querySelector('[data-native]')
    const nativeSpeed = !native || native.selected
    native?.remove()
    if (next.model === 'glb') {
      if (r.duration > 0 && next.action === 'motion') {
        const option = new Option('原速', String(frameRate(r.T, r.duration)))
        option.dataset.native = 'true'
        option.title = r.duration.toFixed(2) + ' 秒 / ' + frameRate(r.T, r.duration).toFixed(1) + ' FPS'
        $('fps').prepend(option)
        if (nativeSpeed) option.selected = true
        else previousSpeed.selected = true
      }
    }
    if (native && nativeSpeed && !$('fps').querySelector('[data-native]')) $('fps').value = '12'
  }
  playback(playing)
  requestAnimationFrame(animate)
  return {
    load,
    current: () => frame,
    jump(t) {
      playback(false)
      frame = t
      show()
    },
  }
}
