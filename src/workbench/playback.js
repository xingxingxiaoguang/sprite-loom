import { $, icon } from './dom.js'
import { frameRate, playhead, previewRate } from '../timing.js'

export function createPlayback(showAt) {
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let clock,
    plan,
    repeat = true,
    ended = false,
    frame = 0,
    count = 0
  const speed = $('fps')
  function sync() {
    clock?.run(playing && !document.hidden && !document.querySelector('dialog[open]'), performance.now())
  }
  function playback(v) {
    playing = v
    sync()
    icon('play', v ? 'pause' : 'play')
    $('play').setAttribute('aria-label', v ? '暂停播放' : '播放')
  }
  function animate(now) {
    if (playing && clock) {
      const state = clock.read(now)
      if (frame !== state.frame) {
        frame = state.frame
        showAt(frame)
      }
      if (state.ended) {
        ended = true
        playback(false)
      }
    }
    requestAnimationFrame(animate)
  }
  function jump(index) {
    if (!clock) return
    playback(false)
    ended = false
    frame = index
    clock.seek(frame, performance.now())
    showAt(frame)
  }
  function step(v) {
    if (count) jump((frame + count + v) % count)
  }
  $('prev').onclick = () => step(-1)
  $('next').onclick = () => step(1)
  $('play').onclick = () => {
    if (ended) jump(0)
    playback(!playing)
  }
  function loop(value) {
    repeat = value
    $('loop').setAttribute('aria-pressed', String(value))
    clock?.repeat(value, performance.now())
  }
  $('loop').onclick = () => loop(!repeat)
  speed.onchange = () => {
    if (plan)
      clock.rate(speed.value === 'native' ? plan : previewRate(plan, Number(speed.value)), performance.now())
  }
  document.addEventListener('visibilitychange', sync)
  const observer = new MutationObserver(sync)
  for (const id of ['guide', 'library', 'viewer'])
    observer.observe($(id), { attributes: true, attributeFilter: ['open'] })
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey) return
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
    jump(Math.max(0, Math.min(count - 1, Math.floor(((e.clientX - rect.left) / rect.width) * count))))
  }
  $('strip').onpointerdown = (e) => {
    $('strip').setPointerCapture(e.pointerId)
    seek(e)
  }
  $('strip').onpointermove = (e) => {
    if ($('strip').hasPointerCapture(e.pointerId)) seek(e)
  }

  function load(r, changedInput) {
    frame = changedInput || !count ? 0 : Math.floor((frame * r.T) / count)
    count = r.T
    plan = r.timeline
    if (changedInput) {
      speed.value = 'native'
      loop(plan.loop === true)
    }
    const seconds = plan.durationUs / 1e6
    speed.querySelector('[data-native]').title =
      seconds.toFixed(3) + ' 秒 / ' + frameRate(count, seconds).toFixed(1) + ' FPS'
    clock = playhead(plan, repeat)
    clock.seek(frame, performance.now())
    speed.onchange()
    playback(playing || (ended && changedInput))
    ended = false
  }
  playback(playing)
  requestAnimationFrame(animate)
  return { load, current: () => frame, jump }
}
