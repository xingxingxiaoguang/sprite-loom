import { createBakeClient } from './bake-client.js'
import { createControls } from './controls.js'
import { createViewer } from './viewer.js'
import { createPlayback } from './playback.js'
import { createPreview } from './preview.js'
import { createReviewPanel } from './review-panel.js'
import { createExports } from './exports.js'
import { libraryPanel } from './library/library.js'
import { $, saveFile } from './dom.js'

const preview = createPreview()
const player = createPlayback(preview.showAt)
const review = createReviewPanel(player, (clip, reference) =>
  preview.refresh(clip, reference, player.current()),
)
let current
const downloads = createExports(() => ({ ...current, frame: player.current() }))
const client = createBakeClient({
  onStart: () => downloads.enable(false),
  onFailure(config) {
    if (config.model === 'glb') controls.fallback()
  },
  onDone(input, clip) {
    const { config } = input
    const changed =
      current?.file !== input.file ||
      ['model', 'action', 'clipIndex'].some((key) => current?.config[key] !== config[key])
    current = { ...input, clip }
    controls.complete(clip, config)
    player.load(clip, changed)
    review.load(clip, changed)
    downloads.enable(true)
  },
})
const controls = createControls({
  openGame: createViewer(),
  request: client.request,
  resetView: preview.reset,
  clearReview: review.clear,
})
libraryPanel({ install: controls.install, save: saveFile })
$('help').onclick = () => $('guide').showModal()
$('close').onclick = () => $('guide').close()
$('guide').onclick = (e) => {
  if (e.target === $('guide')) $('guide').close()
}
controls.start()
