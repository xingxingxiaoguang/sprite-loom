import { unzipSync } from 'fflate'
import { readGame } from '../delivery/reader.js'
import { bufferLimit } from '../settings.js'

export async function decodeGame(json, png) {
  const data = new DataView(png.buffer, png.byteOffset, png.byteLength)
  if (data.byteLength < 24 || data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a)
    throw Error('需要 PNG 图集')
  const width = data.getUint32(16),
    height = data.getUint32(20)
  const game = readGame(JSON.parse(new TextDecoder().decode(json)), width, height)
  const image = await createImageBitmap(new Blob([png], { type: 'image/png' }))
  if (image.width !== width || image.height !== height) {
    image.close()
    throw Error('图集尺寸错误')
  }
  return { ...game, image }
}

export function drawGame(ctx, { image, manifest }, action, frame, direction) {
  const { rect, offset } = manifest.actions[action].frames[frame].cells[direction]
  ctx.clearRect(0, 0, manifest.size, manifest.size)
  ctx.drawImage(image, ...rect, ...offset, rect[2], rect[3])
}

export async function openGame(files) {
  const list = Array.from(files)
  if (list.reduce((n, f) => n + f.size, 0) > bufferLimit) throw Error('成品包超过读取上限')
  let png, json
  if (list.length === 1 && /\.zip$/i.test(list[0].name)) {
    const entries = unzipSync(new Uint8Array(await list[0].arrayBuffer()), {
      filter: ({ name, originalSize }) =>
        (name === 'atlas.png' && originalSize <= bufferLimit) ||
        (name === 'actions.json' && originalSize <= 16 * 1024 * 1024),
    })
    png = entries['atlas.png']
    json = entries['actions.json']
  } else {
    const get = async (name) => new Uint8Array(await list.find((f) => f.name === name)?.arrayBuffer())
    png = await get('atlas.png')
    json = await get('actions.json')
  }
  if (!png?.length || !json?.length)
    throw Error('请同时选择 atlas.png 和 actions.json，或包含两者的单角色 ZIP')
  return decodeGame(json, png)
}
