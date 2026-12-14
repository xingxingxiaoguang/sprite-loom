import { bake } from '../bake.js'
self.onmessage = async ({ data }) => {
  try {
    const start = performance.now()
    const result = await bake(data, (progress) => self.postMessage({ progress }))
    self.postMessage({ result, elapsed: Math.round(performance.now() - start) })
  } catch (e) {
    self.postMessage({ error: e.message || '无法读取动画数据' })
  }
}
