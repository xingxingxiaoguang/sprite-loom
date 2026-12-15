import { $, toast } from './dom.js'

// Invalidate in-flight messages immediately, including during debounce.
export function createBakeClient({ onStart, onDone, onFailure }) {
  let worker, timeout
  function request(input, delay) {
    clearTimeout(timeout)
    worker?.terminate()
    worker = null
    onStart()
    $('status').textContent = '正在烘焙'
    $('summary').textContent = '分析顶点轨迹和覆盖率…'
    $('time').textContent = ''
    $('busy').textContent = '正在烘焙…'
    $('busy').hidden = false
    document.body.classList.add('busy')
    timeout = setTimeout(() => start(input), delay)
  }
  function start(input) {
    const next = input.config
    const task = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker = task
    function finish() {
      task.terminate()
      worker = null
      $('busy').hidden = true
      document.body.classList.remove('busy')
    }
    function fail(message) {
      if (worker !== task) return
      finish()
      $('status').textContent = '烘焙未完成'
      $('summary').textContent = '请调整设置或切换模型'
      toast(message)
      onFailure(next)
    }
    task.onerror = (e) => fail(e.message || '烘焙线程未能启动')
    task.onmessage = ({ data }) => {
      if (worker !== task) return
      if (data.error) return fail(data.error)
      if (data.progress) {
        $('busy').textContent = '正在烘焙 ' + Math.round(data.progress * 100) + '%'
        return
      }
      finish()
      const { result: r, elapsed } = data
      $('memory').textContent = (r.bytes / 1048576).toFixed(1) + ' MiB'
      $('status').textContent = '烘焙完成'
      $('time').textContent = elapsed + ' ms'
      $('summary').textContent =
        r.n + ' × ' + r.n + ' px · ' + r.T + ' 帧 · ' + r.vertices.toLocaleString() + ' 顶点'
      if (next.model === 'glb' && r.duration && next.action === 'motion')
        $('summary').textContent += ' · ' + r.duration.toFixed(2) + ' s'
      if (r.timeline.loop === null) $('summary').textContent += ' · 循环待确认，按段内计算'
      $('summary').dataset.base = $('summary').textContent

      onDone(input, r)
    }
    task.postMessage({ ...next, file: input.file })
  }
  return { request }
}
