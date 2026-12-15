import { format } from '../../settings.js'
import { playhead } from '../../timing.js'
import { $ } from '../dom.js'
import { decodeGame, drawGame } from '../game.js'
import { zipSync } from 'fflate'
import './library.css'

const { size } = format
const title = (entry) => entry.label + (entry.ratio ? ' · ' + entry.ratio + ' 头身' : '')
async function read(entry, ext) {
  const hash = { png: entry.atlasHash, json: entry.manifestHash, glb: entry.assetHash }[ext]
  if (!hash) throw Error('请重新生成角色库')
  const res = await fetch('/library/' + entry.id + '.' + ext + '?v=' + hash.slice(0, 12))
  if (!res.ok) throw Error('读取资源失败')
  const bytes = await res.arrayBuffer()
  const sha = await crypto.subtle.digest('SHA-256', bytes)
  if (Array.from(new Uint8Array(sha), (n) => n.toString(16).padStart(2, '0')).join('') !== hash)
    throw Error('角色版本不一致，请刷新')
  return bytes
}

async function assets(entry) {
  const [json, png] = await Promise.all([read(entry, 'json'), read(entry, 'png')])
  return [new Uint8Array(json), new Uint8Array(png)]
}

export function libraryPanel({ install, save }) {
  const panel = $('library'),
    grid = $('libGrid')
  let records,
    category = '',
    running = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let animation,
    loading = false
  const cards = new Set(),
    choices = new Map()
  const observer = new IntersectionObserver(
    (events) => {
      for (const e of events) {
        const card = e.target.card
        if (!card) continue
        card.visible = e.isIntersecting
        if (card.visible) load(card)
        else release(card)
      }
    },
    { root: grid, rootMargin: '128px' },
  )
  function release(card) {
    card.game?.image.close()
    card.game = null
    card.clock = null
  }
  async function load(card) {
    if (card.game || card.pending) return
    card.pending = true
    try {
      const game = await decodeGame(...(await assets(card.entry)))
      if (!cards.has(card) || !card.visible || !panel.open) {
        game.image.close()
        return
      }
      card.game = game
      card.update()
    } catch {
      release(card)
      card.badge.textContent = '图集读取失败'
    } finally {
      card.pending = false
    }
  }
  function sync() {
    const now = performance.now()
    for (const card of cards) card.clock?.run(running && panel.open && !document.hidden, now)
  }
  document.addEventListener('visibilitychange', sync)
  function animate(now) {
    if (!panel.open) return
    for (const card of cards) {
      if (!card.visible || !card.game) continue
      const { game, ctx, index } = card
      const { frame } = card.clock.read(now)
      if (card.prev === frame) continue
      card.prev = frame
      drawGame(ctx, game, index, frame, 0)
    }
    animation = requestAnimationFrame(animate)
  }
  async function openEntry(card) {
    if (loading) return
    loading = true
    const ticket = ++revision
    const { entry, index } = card
    card.button.disabled = true
    try {
      const file = await read(entry, 'glb')
      if (panel.open && ticket === revision) {
        install(file, title(entry), entry, index)
        panel.close()
      }
    } catch (e) {
      $('libCount').textContent = e.message
    } finally {
      loading = false
      card.button.disabled = false
    }
  }
  async function pack(entry, button) {
    button.disabled = true
    try {
      const [json, atlas] = await assets(entry)
      save(
        new Blob([zipSync({ 'atlas.png': atlas, 'actions.json': json }, { level: 0 })], {
          type: 'application/zip',
        }),
        entry.id + '-' + size + '-stable.zip',
      )
    } catch {
      $('libCount').textContent = '图集下载失败，请重试'
    } finally {
      button.disabled = false
    }
  }
  function render() {
    if (!records) return
    const tag = $('motionFilter').value,
      q = $('searchLibrary').value.trim().toLowerCase()
    observer.disconnect()
    for (const card of cards) release(card)
    cards.clear()
    grid.replaceChildren()
    grid.scrollTop = 0
    let count = 0
    for (const entry of records) {
      if (category && entry.kind !== category) continue
      const name = title(entry)
      const match = [name, entry.id, entry.theme, entry.kind].join(' ').toLowerCase().includes(q)
      const matched = entry.clips.flatMap((clip, i) =>
        (!tag || clip.tag === tag) &&
        (match || [clip.name, clip.tag, clip.label].join(' ').toLowerCase().includes(q))
          ? [i]
          : [],
      )
      if (!matched.length) continue
      count += matched.length
      const item = $('roleTemplate').content.firstElementChild.cloneNode(true)
      const button = item.querySelector('.portrait'),
        select = item.querySelector('select'),
        download = item.querySelector('.packAsset')
      const card = {
        entry,
        button,
        badge: item.querySelector('.badge'),
        ctx: item.querySelector('canvas').getContext('2d'),
      }
      card.ctx.canvas.width = card.ctx.canvas.height = size
      item.card = card
      item.querySelector('.badge').textContent = entry.ratio ? entry.ratio + ' 头身' : entry.theme
      item.querySelector('strong').textContent = entry.label
      item.querySelector('small').textContent = entry.clips.length + ' 段'
      button.setAttribute('aria-label', '载入' + name)
      select.setAttribute('aria-label', name + '的动作')
      for (const i of matched) select.add(new Option(entry.clips[i].label, i))
      const old = choices.get(entry.id)
      if (matched.includes(old)) select.value = old
      else if (!q && !tag && entry.ratio) select.value = '1'
      function update() {
        card.index = Number(select.value)
        card.prev = -1
        const c = entry.clips[card.index]
        // Cards repeat for browsing regardless of the authored seam.
        if (card.game) {
          card.clock = playhead(card.game.clocks[card.index], true)
          card.clock.run(running && panel.open && !document.hidden, performance.now())
        }
        select.title = c.name + ' · ' + c.duration.toFixed(2) + ' 秒 · ' + (c.loop ? '循环' : '单次')
        button.title = '在工作台打开 ' + name + ' · ' + c.label
      }
      select.onchange = () => {
        update()
        choices.set(entry.id, card.index)
      }
      card.update = update
      update()
      button.onclick = () => openEntry(card)
      download.title = '下载' + name + '全部 ' + entry.clips.length + ' 段的图集和清单'
      download.setAttribute('aria-label', download.title)
      download.onclick = () => pack(entry, download)
      grid.append(item)
      cards.add(card)
      observer.observe(item)
    }
    $('libCount').textContent = cards.size + ' 个角色条目 · ' + count + ' 段动作'
    if (!cards.size) {
      const message = document.createElement('p')
      message.textContent = '没有符合条件的动作。试试清除搜索或切换分类。'
      grid.append(message)
    }
  }
  let revision = 0
  function filters() {
    const tags = new Set(records.flatMap((r) => r.clips.map((c) => c.tag)))
    for (const tag of tags) $('motionFilter').add(new Option(tag, tag))
    const kinds = ['', ...new Set(records.map((r) => r.kind))]
    for (const kind of kinds) {
      const b = document.createElement('button')
      b.textContent = kind || '全部'
      b.setAttribute('aria-pressed', String(kind === category))
      b.onclick = () => {
        category = kind
        for (const el of $('kinds').children) el.setAttribute('aria-pressed', String(el === b))
        render()
      }
      $('kinds').append(b)
    }
  }
  async function show() {
    if (panel.open) return
    panel.showModal()
    if (location.hash !== '#library') history.replaceState(null, '', '#library')
    try {
      if (!records) {
        $('libCount').textContent = '正在读取…'
        const res = await fetch('/library/index.json', { cache: 'no-cache' })
        if (!res.ok) throw Error()
        const rows = await res.json()
        if (!Array.isArray(rows) || !rows.length) throw Error()
        records = rows
        filters()
        records.sort((a, b) => (a.displayOrder ?? rows.length) - (b.displayOrder ?? rows.length))
        const models = new Set(records.map((r) => r.sourceId)).size
        $('libTotals').textContent = models + ' 个模型 + ' + (records.length - models) + ' 个比例变体'
      }
      if (!panel.open) return
      if (!cards.size) render()
      else for (const card of cards) if (card.visible) load(card)
      sync()
      cancelAnimationFrame(animation)
      animation = requestAnimationFrame(animate)
    } catch {
      $('libCount').textContent = '动作库暂不可用'
      const hint = document.createElement('p')
      hint.textContent = import.meta.env.DEV
        ? '请在项目目录运行 npm run init，完成后重新启动开发服务。也可以关闭此窗口，直接导入 GLB。'
        : '此工作台未载入角色库。可直接导入 GLB。如需附带角色库，请先运行 npm run init，再运行 npm run build:library。'
      grid.replaceChildren(hint)
    }
  }
  panel.onclose = () => {
    revision++
    for (const card of cards) release(card)
    cancelAnimationFrame(animation)
    sync()
    if (location.hash === '#library') history.replaceState(null, '', location.pathname + location.search)
  }
  panel.onclick = (e) => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) panel.close()
  }
  $('libPlay').textContent = running ? '暂停' : '播放'
  $('libPlay').onclick = () => {
    $('libPlay').textContent = (running = !running) ? '暂停' : '播放'
    sync()
  }
  $('libBg').onclick = () => grid.classList.toggle('lightCards')
  $('motionFilter').onchange = render
  $('searchLibrary').oninput = render
  $('closeLibrary').onclick = () => panel.close()
  $('openLibrary').onclick = show
  window.addEventListener('hashchange', () => {
    if (location.hash === '#library') show()
    else panel.close()
  })
  if (location.hash === '#library') show()
}
