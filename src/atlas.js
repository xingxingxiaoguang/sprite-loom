// Same convention for a workbench download and a full-library batch.
export function atlasSpec(entry) {
  return {
    ...entry,
    method: 'B2.5',
    outline: false,
    frameWidth: 64,
    frameHeight: 64,
    framesPerClip: 24,
    layout: 'row = clip index, column = frame index, zero based',
    sourceLicense: 'CC0-1.0',
    clips: entry.clips.map((c, row) => ({ ...c, row, fps: 24 / c.duration })),
  }
}
