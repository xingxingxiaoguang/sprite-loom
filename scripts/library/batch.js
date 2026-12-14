import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker, workerData, isMainThread, parentPort } from 'node:worker_threads'

// Workers own disjoint roles, and only the parent publishes a complete result.
// Large PNGs stay on disk. Small reports travel over the worker message port.
export async function runBatch(url, entries, processRole, publish) {
  if (!isMainThread) {
    for (const role of workerData.entries) {
      const result = await processRole(role, workerData.stage)
      parentPort.postMessage({ id: role.id, result })
    }
    return
  }

  const count = Math.min(4, entries.length)
  const stage = mkdtempSync(join(tmpdir(), 'spriteloom-'))
  const workers = []
  const results = new Map()
  try {
    await Promise.all(
      Array.from(
        { length: count },
        (_, i) =>
          new Promise((resolve, reject) => {
            const batch = entries.filter((_, index) => index % count === i)
            const worker = new Worker(new URL(url), { workerData: { stage, entries: batch } })
            workers.push(worker)
            worker.on('message', ({ id, result }) => {
              results.set(id, result)
              console.log(id)
            })
            worker.once('error', reject)
            worker.once('exit', (code) => (code ? reject(Error('Worker exit ' + code)) : resolve()))
          }),
      ),
    )
    if (entries.some((e) => !results.has(e.id))) throw Error('Incomplete batch')
    await publish(
      entries.map((e) => results.get(e.id)),
      stage,
    )
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
    rmSync(stage, { recursive: true, force: true })
  }
}
