import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ensureSources } from './sources.js'
import { sourceZip } from './paths.js'

const { values } = parseArgs({
  options: { offline: { type: 'boolean' }, from: { type: 'string' }, help: { type: 'boolean' } },
})
if (values.help) {
  console.log('npm run init -- [--offline] [--from <源目录或源包.zip>]')
  process.exit(0)
}

const root = resolve('assets')
const target = join(root, 'generated')
const backup = join(root, '.previous')
mkdirSync(root, { recursive: true })
if (existsSync(backup)) throw Error('上次发布未完成，请先检查 assets/.previous 和 assets/generated')
const temp = mkdtempSync(join(root, '.init-'))
function run(script, ...args) {
  execFileSync(process.execPath, [join(import.meta.dirname, script), ...args], {
    stdio: 'inherit',
    env: { ...process.env, SPRITELOOM_OUTPUT: temp },
  })
}

try {
  const from = values.from
  console.log('1/4 核对原始素材', from || (values.offline ? '离线缓存' : '本地缓存、源包或清单下载'))
  console.log(
    await ensureSources({ from, fallbackZip: sourceZip, offline: values.offline }),
    '份原始模型通过 SHA-256 校验',
  )
  console.log('2/4 预处理模型与动作')
  run('prepare.js')
  console.log('3/4 烘焙图集')
  run('bake.js')
  console.log('4/4 校验、打包并复测全部帧')
  run('check.js', '--zip')
  run('probe.js')

  // Publish only a complete generation. Do not write into a live library.
  if (existsSync(target)) renameSync(target, backup)
  try {
    renameSync(temp, target)
  } catch (err) {
    if (existsSync(backup)) renameSync(backup, target)
    throw err
  }
  rmSync(backup, { recursive: true, force: true })
  console.log('资产库已生成。运行 npm run dev 后打开 http://127.0.0.1:5173/#library')
} catch (err) {
  console.error(err.message)
  console.error('可使用 npm run init -- --from <源包.zip 或源目录> 离线重建，详见 docs/init.md')
  process.exitCode = 1
} finally {
  rmSync(temp, { recursive: true, force: true })
}
