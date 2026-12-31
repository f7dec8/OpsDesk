// 빌드한 배포본을 시험용 데이터 폴더로 실행한다. 실제 업무 데이터는 사용하지 않는다.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LAUNCHER_ENV, UNSUPPORTED_ENV } from '../server/utils/runtime-env.ts'

const root = join(import.meta.dirname, '..')
const entry = join(root, '.output', 'server', 'index.mjs')
if (!existsSync(entry)) {
  console.error('배포본이 없습니다. 먼저 pnpm build를 실행하세요.')
  process.exit(1)
}

const env: NodeJS.ProcessEnv = {
  ...process.env,
  OPSDESK_DATA_DIR: join(root, '.data-preview'),
  NITRO_HOST: '127.0.0.1',
  NITRO_PORT: '47832',
}
for (const name of [...UNSUPPORTED_ENV, ...LAUNCHER_ENV]) Reflect.deleteProperty(env, name)

const server = spawn(process.execPath, [entry], { env, stdio: 'inherit' })
server.on('exit', code => process.exit(code ?? 1))
