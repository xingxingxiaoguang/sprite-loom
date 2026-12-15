import { applyReview, selected, outputStats, previewChoice } from '../pipeline/review.js'
import { $, toast, saveFile } from './dom.js'
import { pad } from '../delivery/images.js'
import { reviewBundle } from '../delivery/review.js'
export function createReviewPanel(player, onChange) {
  let clip,
    alternate = false
  const decisions = new Map()
  let activeEvent = 0

  function load(r, changed) {
    const same = r.review && r.review.signature === clip?.review?.signature
    clip = r
    if (r.review) {
      const saved = decisions.get(r.review.signature)
      if (saved) applyReview(r, saved)
      if (!same)
        activeEvent = Math.max(
          0,
          r.review.events.findIndex((e) => e.status === 'review'),
        )
    }
    const hits = clip.recovery.detected
    $('locateHit').textContent =
      '定位形变帧  ·  ' +
      (hits.length <= 3 ? hits.map((t) => pad(t + 1)).join(' / ') : '共 ' + hits.length + ' 帧')
    if (!same) {
      alternate = false
      if (changed) document.querySelector('.options').scrollTop = 0
    }
    refresh()
  }
  function wholeReview() {
    return clip?.review?.scope === 'clip'
  }
  function navigation() {
    return wholeReview() ? clip.review.events[0].runs : clip.review.events
  }
  function decisionIndex() {
    return wholeReview() ? 0 : activeEvent
  }
  $('locateHit').onclick = () => {
    const hits = clip.recovery.detected
    if (!hits.length) return
    player.jump(hits.find((i) => i > player.current()) ?? hits[0])
  }
  function reviewPanel() {
    const whole = wholeReview()
    const { groups, coverage } = outputStats(clip)
    $('groups').textContent = groups
    $('coverage').textContent = (coverage * 100).toFixed(1) + '%'
    $('review').hidden = !clip.review
    $('locateHit').hidden = !!clip.review || !clip.recovery.detected.length
    const why = {
      disabled: '形变保护已关闭',
      insufficient: '正常帧未过半，沿用全帧拟合',
      unfitted: '未找到可靠运动组',
      identical: '候选与成品一致',
      unsupported: '形变帧依据不足，仅重算正常帧',
    }
    const reason = why[clip.recovery.reason]
    $('fallback').hidden = !reason
    $('fallback').textContent = reason ?? ''
    if (!clip.review) return
    const events = navigation()
    const current = clip.review.events[decisionIndex()]
    $('reviewTitle').textContent = whole ? '整段复核' : '片段复核'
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
        ? '依据不足 · 保留原样'
        : pending
          ? '待复核 · 保留原样'
          : (current.choice === 'auto' ? '自动' : '已选') +
            ' · ' +
            (selected(current) ? '用候选' : '保留原样')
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
    player.jump(frames[advance ? (frames.indexOf(player.current() + 1) + 1) % frames.length : 0] - 1)
  }
  $('event').onchange = () => {
    activeEvent = Number($('event').value)
    refresh()
    locateEvent()
  }
  $('locate').onclick = () => locateEvent(true)
  function useRecipe(recipe) {
    applyReview(clip, recipe)
    decisions.set(clip.review.signature, clip.review)
    refresh()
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
      toast('已按复核决定更新成品')
    } catch (error) {
      toast(error instanceof SyntaxError ? '无法读取复核 JSON' : error.message)
    }
  }
  $('alternate').onclick = () => {
    alternate = !alternate
    refresh()
    if (alternate) locateEvent()
  }
  function refresh() {
    reviewPanel()
    const index = decisionIndex()
    const event = clip.review?.events[index]
    const canCompare = event && event.status !== 'unavailable'
    if (!canCompare) alternate = false
    const useBase = event && selected(event)
    const label = useBase ? '保留原样' : '补偿候选'
    $('alternate').hidden = !canCompare
    $('alternate').textContent = alternate ? '左侧恢复原始渲染' : '左侧预览 · ' + label
    $('alternate').setAttribute('aria-pressed', String(alternate))
    const reference = alternate ? previewChoice(clip, index, useBase ? 'base' : 'candidate') : clip.raw
    $('beforeLabel').textContent = alternate ? label : '原始渲染'
    $('before').setAttribute('aria-label', $('beforeLabel').textContent)

    onChange(clip, reference)
  }
  return {
    load,
    clear() {
      decisions.clear()
    },
  }
}
