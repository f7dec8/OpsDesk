import { dirname, join } from 'node:path'
import { openDatabase } from '../database/migrate'

// 포트를 열기 전에 실행된다. 여기서 예외가 나면 서버는 시작되지 않는다.
export default defineNitroPlugin((nitroApp) => {
  // 개발 서버는 환경 변수를 무시하고 항상 저장소의 시험용 폴더를 사용한다.
  const dataDir = import.meta.dev
    ? join(process.cwd(), '.data')
    : readRuntimeEnv(process.env).dataDir
  const migrationsFolder = import.meta.dev
    ? join(process.cwd(), 'server/database/migrations')
    : join(dirname(process.argv[1]!), 'migrations')

  const connection = openDatabase(dataDir, migrationsFolder)
  setDb(connection)
  nitroApp.hooks.hook('close', () => {
    connection.close()
  })
})
