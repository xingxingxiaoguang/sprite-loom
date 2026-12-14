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
export const $ = (id) => document.getElementById(id)
export function icon(id, name) {
  $(id).innerHTML = '<i data-lucide="' + name + '"></i>'
  createIcons({ icons })
}
createIcons({ icons })
let toastTimer
export function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4500)
}
export function saveFile(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
