import { defaults, format, sizes, frameCounts } from '../settings.js'
import { samples, actionsFor } from '../samples/catalog.js'
import { $, toast } from './dom.js'

export function createControls({ request, resetView, clearReview, openGame }) {
  let file,
    size = format.size,
    libraryEntry = null,
    requestedTake = 0
  for (const [key, sample] of Object.entries(samples)) $('model').add(new Option(sample.label, key))
  for (const count of frameCounts)
    $('frames').add(new Option(count + ' 帧', count, false, count === format.frames))
  for (const n of sizes) {
    const b = document.createElement('button')
    b.textContent = n
    b.dataset.size = n
    b.onclick = () => {
      setSize(n)
      schedule()
    }
    $('sizes').append(b)
  }
  function setSize(n) {
    size = n
    for (const b of $('sizes').children) b.setAttribute('aria-pressed', String(+b.dataset.size === n))
  }
  function actions() {
    const previous = $('action').value
    const items = actionsFor($('model').value)
    $('action').replaceChildren(...Object.entries(items).map(([k, v]) => new Option(v, k)))
    if (Object.hasOwn(items, previous)) $('action').value = previous
  }
  function settings() {
    return {
      ...($('model').value === 'glb' && $('action').value === 'motion'
        ? {
            clipIndex: requestedTake,
            loop: libraryEntry?.clips[requestedTake]?.loop,
            ...(libraryEntry ? { framing: libraryEntry.framing } : {}),
          }
        : {}),
      model: $('model').value,
      action: $('action').value,
      frames: +$('frames').value,
      size,
      protect: $('protect').checked,
      edgeStrength: +$('strength').value,
      outline: $('outline').checked,
      ...($('inner').checked
        ? {
            innerStrength: +$('innerStrength').value,
            innerDepth: +$('innerDepth').value,
            innerCrease: +$('innerCrease').value,
            innerAdaptive: $('innerAdaptive').checked,
            innerColor: $('innerMode').value === 'auto' ? 'auto' : $('innerColor').value,
          }
        : {}),
    }
  }
  function updateControls() {
    const inMotion = $('model').value === 'glb' && $('action').value === 'motion'
    $('clipField').hidden = !inMotion || $('take').options.length < 2
    $('innerFields').hidden = !$('inner').checked
    $('inkSwatch').hidden = $('innerMode').value === 'auto'
    for (const input of sliders) {
      const value = input.value + '%'
      input.closest('label').querySelector('output').textContent = value === '0%' ? '关闭' : value
      input.style.setProperty('--val', value)
    }
  }
  function schedule(delay = 20) {
    updateControls()
    const config = settings()
    request(
      {
        config,
        file: config.model === 'glb' ? file : undefined,
        entry: config.model === 'glb' ? libraryEntry : null,
        asset: $('model').selectedOptions[0].textContent,
      },
      delay,
    )
  }
  function complete(r, next) {
    if (next.model === 'glb') {
      $('take').replaceChildren(
        ...r.clips.map(
          (name, i) => new Option(libraryEntry ? libraryEntry.clips[i].label + ' · ' + name : name, i),
        ),
      )
      $('take').value = String(requestedTake)
      if (!r.clip) $('action').options[0].textContent = '静态平移'
    }
    updateControls()
  }
  function selectSample() {
    $('model').value = 'sprout'
    actions()
    $('action').value = 'motion'
  }
  $('take').onchange = () => {
    requestedTake = Number($('take').value)
    schedule()
  }
  for (const id of ['action', 'frames', 'protect', 'outline', 'innerMode', 'innerAdaptive']) {
    $(id).onchange = () => schedule()
  }
  const sliders = document.querySelectorAll('.weight input[type=range]')
  for (const input of sliders) input.oninput = () => schedule(170)
  $('inner').onchange = () => {
    schedule()
    if ($('inner').checked) $('innerFields').scrollIntoView({ block: 'nearest' })
  }
  $('innerColor').oninput = () => {
    $('inkHex').value = $('innerColor').value
    schedule(170)
  }
  $('inkHex').onchange = () => {
    const hex = $('inkHex').value.trim()
    if (!/^#[\da-f]{6}$/i.test(hex)) {
      $('inkHex').value = $('innerColor').value
      return toast('请输入 #RRGGBB 格式的线色')
    }
    $('innerColor').value = hex
    schedule()
  }
  $('inkHex').onkeydown = (event) => {
    if (event.key === 'Enter') event.target.blur()
  }

  $('model').onchange = () => {
    actions()
    schedule()
  }
  $('reset').onclick = () => {
    selectSample()
    resetView(true)
    clearReview()
    resetRendering()
    schedule()
  }
  function resetRendering() {
    setSize(format.size)
    $('frames').value = String(format.frames)
    $('outline').checked = defaults.outline
    $('inner').checked = false
    $('innerStrength').value = 55
    $('innerDepth').value = defaults.innerDepth
    $('innerCrease').value = defaults.innerCrease
    $('innerAdaptive').checked = defaults.innerAdaptive
    $('innerMode').value = defaults.innerColor
    $('innerColor').value = $('inkHex').value = '#321b48'
    $('innerDetail').open = false
    $('protect').checked = defaults.protect
    $('strength').value = defaults.edgeStrength
  }
  resetRendering()
  actions()
  function install(buffer, name, entry = null, index = 0) {
    file = buffer
    libraryEntry = entry
    requestedTake = index
    $('take').replaceChildren()
    document.querySelector('option[value="glb"]')?.remove()
    $('model').add(new Option(name, 'glb'))
    $('model').value = 'glb'
    actions()
    $('action').value = 'motion'
    if (entry) {
      resetRendering()
      resetView(false)
    }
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
    const files = e.dataTransfer.files
    if (!files.length || $('library').open || $('guide').open) return
    if ($('viewer').open || files.length > 1 || /\.(zip|json|png)$/i.test(files[0].name)) openGame(files)
    else load(files[0])
  }

  return {
    install,
    complete,
    start: () => schedule(0),
    fallback() {
      selectSample()
      schedule()
    },
  }
}
