import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../../scripts/cli/spriteloom.js', import.meta.url))
export function projectRun(t, libraryRoot) {
  const temp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'spriteloom-set-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    return dir
  }
  const dir = temp()
  function run(args, job, code = 0, command = 'project') {
    const result = spawnSync(process.execPath, [cli, command, ...args], {
      cwd: dir,
      env: { ...process.env, SPRITELOOM_OUTPUT: libraryRoot ?? join(dir, 'no-library') },
      encoding: 'utf8',
      input: JSON.stringify(job),
    })
    assert.equal(result.status, code, result.stdout + result.stderr)
    return JSON.parse(result.stdout)
  }
  function revise(previous, edit, output, code = 0) {
    const args = [previous, '-']
    if (output) args.push(output)
    return run(args, edit, code, 'revise')
  }
  function detach(name) {
    const destination = temp()
    for (const file of ['atlas.png', 'actions.json'])
      copyFileSync(join(dir, name, 'game', file), join(destination, file))
    return destination
  }
  return { dir, run, revise, detach }
}
