import { playhead } from '../timing.js'
import { openGame, drawGame } from './game.js'
import { $, icon } from './dom.js'
import './viewer.css'

// The viewer never needs the GLB, author directory or worker. Changing the
// direction redraws the current cell without seeking or restarting the clock.
export function createViewer() {
  const dialog = $('viewer'),
    canvas = $('viewerSprite'),
    ctx = canvas.getContext('2d')
  const action = $('viewerAction'),
    views = $('viewerViews'),
    seek = $('viewerSeek')
  let game,
    clock,
    animation,
    playing = false,
    revision = 0,
    frame = 0,
    view = 0
  function sync() {
    clock?.run(dialog.open && playing && !document.hidden, performance.now())
  }
  function playback(active) {
    playing = active
    icon('viewerPlay', active ? 'pause' : 'play')
    $('viewerPlay').setAttribute('aria-label', active ? '暂停成品' : '播放成品')
    sync()
  }
  function show(index) {
    frame = index
    drawGame(ctx, game, action.selectedIndex, frame, view)
    seek.value = String(index + 1)
    $('viewerFrame').textContent = index + 1 + ' / ' + seek.max
  }
  function tick(now) {
    if (!dialog.open || !game) return
    if (playing) {
      const state = clock.read(now)
      if (state.frame !== frame) show(state.frame)
      if (state.ended) playback(false)
    }
    animation = requestAnimationFrame(tick)
  }
  function turn(i) {
    view = i
    for (const [j, b] of Array.from(views.children).entries()) b.setAttribute('aria-pressed', String(i === j))
    show(frame)
  }
  function select() {
    const time = game.clocks[action.selectedIndex]
    clock = playhead(time)
    seek.max = String(time.endsUs.length)
    $('viewerDuration').textContent =
      (time.durationUs / 1e6).toFixed(3) + ' s · ' + (time.loop ? '循环' : '单次')
    show(0)
    sync()
  }
  function jump(index) {
    playback(false)
    clock.seek(index, performance.now())
    show(index)
  }
  function step(n) {
    const count = Number(seek.max)
    jump((frame + count + n) % count)
  }
  async function load(files) {
    const request = ++revision
    if (!dialog.open) dialog.showModal()
    $('viewerError').hidden = true
    try {
      const next = await openGame(files)
      if (request !== revision || !dialog.open) {
        next.image.close()
        return
      }
      cancelAnimationFrame(animation)
      game?.image.close()
      game = next
      const { size, pivot, actions, directions } = game.manifest
      canvas.width = canvas.height = size
      const mark = $('pivotMark')
      mark.style.left = (pivot.canvas[0] * 100) / size + '%'
      mark.style.top = (pivot.canvas[1] * 100) / size + '%'
      mark.title = pivot.canvas.map((v) => v.toFixed(2)).join(', ') + ' px'
      action.replaceChildren(...actions.map((a) => new Option(a.id, a.id)))
      views.replaceChildren(
        ...directions.map((d, i) => {
          const b = document.createElement('button')
          b.className = 'tool'
          b.textContent = d.id
          b.title = d.id + ' · ' + ((d.yaw * 180) / Math.PI).toFixed(1) + '°'
          b.onclick = () => turn(i)
          return b
        }),
      )
      $('viewerEmpty').hidden = true
      $('viewerLoaded').hidden = $('viewerImport').hidden = false
      view = 0
      select()
      turn(0)
      playback(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      animation = requestAnimationFrame(tick)
    } catch (error) {
      $('viewerError').textContent = error.message || '无法读取成品'
      $('viewerError').hidden = false
    }
  }
  $('watch').onclick = () => dialog.showModal()
  $('viewerOpen').onclick = $('viewerImport').onclick = () => $('viewerFiles').click()
  $('viewerFiles').onchange = (e) => {
    const files = Array.from(e.target.files)
    e.target.value = ''
    if (files.length) load(files)
  }
  $('viewerClose').onclick = () => dialog.close()
  dialog.onclose = () => {
    revision++
    cancelAnimationFrame(animation)
    game?.image.close()
    game = clock = null
    $('viewerEmpty').hidden = false
    $('viewerLoaded').hidden = $('viewerImport').hidden = $('viewerError').hidden = true
  }
  $('viewerPivot').onclick = (e) => {
    const mark = $('pivotMark')
    mark.hidden = !mark.hidden
    e.currentTarget.setAttribute('aria-pressed', String(!mark.hidden))
  }
  $('viewerBg').onclick = () => dialog.classList.toggle('light')
  $('viewerPlay').onclick = () => {
    if (clock.read(performance.now()).ended) jump(0)
    playback(!playing)
  }
  $('viewerPrev').onclick = () => step(-1)
  $('viewerNext').onclick = () => step(1)
  seek.oninput = () => jump(Number(seek.value) - 1)
  action.onchange = select
  dialog.onkeydown = (e) => {
    if (!game || e.target === action || e.target === seek || e.ctrlKey || e.altKey || e.metaKey) return
    const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!delta) return
    e.preventDefault()
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      turn((view + delta + views.children.length) % views.children.length)
    else step(delta)
  }
  document.addEventListener('visibilitychange', sync)
  return load
}
