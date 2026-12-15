import { sequenceSpec } from '../delivery/atlas.js'
import { framePng, sheetPng, sequenceZip, pad } from '../delivery/images.js'
import { sheetLayout } from '../settings.js'
import { $, toast, saveFile } from './dom.js'
export function createExports(current) {
  function menu(open) {
    $('menu').hidden = !open
    $('save').setAttribute('aria-expanded', String(open))
  }
  $('save').onclick = () => menu($('menu').hidden)
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.export')) menu(false)
  })
  function download(mode) {
    menu(false)
    const { clip, config, asset, entry, frame } = current()
    const { n, T } = clip
    const meta = sequenceSpec(clip, config, +$('fps').value, asset, entry)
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

    if (mode === 'zip')
      return saveFile(new Blob([sequenceZip(clip, meta)], { type: 'application/zip' }), name + '.zip')
    const sheet = mode === 'sheet'
    const { columns, rows } = sheetLayout(T)
    const pixels = sheet ? sheetPng(clip) : framePng(clip.stable.frames[frame], n)
    const suffix = sheet ? columns + 'x' + rows : pad(frame + 1)
    saveFile(new Blob([pixels], { type: 'image/png' }), name + '-' + suffix + '.png')
  }
  for (const button of document.querySelectorAll('[data-out]')) {
    button.onclick = () => {
      try {
        download(button.dataset.out)
      } catch {
        toast('导出失败，请重试')
      }
    }
  }
  return {
    enable(enabled) {
      $('save').disabled = !enabled
      menu(false)
    },
  }
}
