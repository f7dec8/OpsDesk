import { win32 } from 'node:path'

/** `pnpm dev`가 사용하는 포트. package.json의 dev 명령과 같아야 한다. */
export const DEV_PORT = 47833

/** 값이 있으면 Nitro가 HTTP 포트 대신 소켓이나 HTTPS로 열리는 변수 */
export const UNSUPPORTED_ENV = ['NITRO_UNIX_SOCKET', 'NITRO_SSL_CERT', 'NITRO_SSL_KEY']

/** 런처만 지정하는 변수 */
const LAUNCHER_ENV = ['OPSDESK_EXIT_ON_STDIN_END', 'OPSDESK_INSTANCE_ID']

/** 런처 없이 실행할 때 물려받으면 안 되는 변수를 뺀다. Windows의 환경 변수는 대소문자를 구분하지 않는다. */
export function withoutInheritedEnv(env: Record<string, string | undefined>) {
  const names = [...UNSUPPORTED_ENV, ...LAUNCHER_ENV]
  return Object.fromEntries(Object.entries(env).filter(([name]) => !names.includes(name.toUpperCase())))
}

/** 배포본의 환경 변수를 확인한다. 잘못된 값을 기본값으로 대신하지 않고 예외를 던진다. */
export function readRuntimeEnv(env: Record<string, string | undefined>) {
  const dataDir = env.OPSDESK_DATA_DIR
  // \OpsDesk처럼 드라이브가 없는 경로는 실행 위치에 따라 다른 폴더가 되므로 거부한다.
  if (!dataDir || !win32.isAbsolute(dataDir) || win32.parse(dataDir).root.length === 1) {
    throw new Error('OPSDESK_DATA_DIR에 드라이브를 포함한 데이터 폴더의 절대 경로를 지정해야 합니다.')
  }
  if (env.NITRO_HOST !== '127.0.0.1') {
    throw new Error('NITRO_HOST는 127.0.0.1이어야 합니다.')
  }
  const port = Number(env.NITRO_PORT)
  if (!/^\d+$/.test(env.NITRO_PORT ?? '') || port < 1024 || port > 65535) {
    throw new Error('NITRO_PORT는 1024~65535의 정수여야 합니다.')
  }
  const unsupported = UNSUPPORTED_ENV.filter(name => env[name])
  if (unsupported.length) {
    throw new Error(`지원하지 않는 환경 변수가 있습니다: ${unsupported.join(', ')}`)
  }
  return { dataDir, port }
}
