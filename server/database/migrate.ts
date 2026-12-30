import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'

const HISTORY = '__drizzle_migrations'

/**
 * DB를 열고 아직 적용하지 않은 마이그레이션을 적용한다.
 * Nitro 플러그인은 비동기를 기다리지 않으므로 모든 작업을 동기로 처리한다.
 */
export function openDatabase(dataDir: string, migrationsFolder: string) {
  const files = readMigrationFiles({ migrationsFolder })

  const databaseDir = join(dataDir, 'database')
  const databaseFile = join(databaseDir, 'ops-desk.db')
  const existed = existsSync(databaseFile)
  mkdirSync(databaseDir, { recursive: true })

  const db = new Database(databaseFile)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = FULL')

    if (findPending(db, files).length) {
      if (existed) createBackup(db, dataDir)
      applyMigrations(db, files)
    }

    db.pragma('foreign_keys = ON')
    return db
  }
  catch (error) {
    db.close()
    throw error
  }
}

type MigrationFiles = ReturnType<typeof readMigrationFiles>

/** 적용된 이력이 파일 목록의 앞부분과 순서까지 같은지 확인하고 나머지를 돌려준다. */
function findPending(db: Database.Database, files: MigrationFiles) {
  const hasHistory = db
    .prepare('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?')
    .get(HISTORY)
  const history = hasHistory
    ? db.prepare(`SELECT hash FROM ${HISTORY} ORDER BY id ASC`).pluck().all()
    : []

  if (history.some((hash, index) => files[index]?.hash !== hash)) {
    throw new Error('DB의 변경 이력이 이 프로그램 버전과 맞지 않습니다. DB를 만든 버전 이상의 프로그램으로 실행하세요.')
  }
  return files.slice(history.length)
}

function applyMigrations(db: Database.Database, files: MigrationFiles) {
  // 트랜잭션 안에서는 적용되지 않는다. 켜진 채로 테이블을 다시 만들면 하위 데이터가 삭제된다.
  db.pragma('foreign_keys = OFF')

  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS ${HISTORY} (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)`)
    const insertHistory = db.prepare(`INSERT INTO ${HISTORY} (hash, created_at) VALUES (?, ?)`)

    for (const file of findPending(db, files)) {
      for (const statement of file.sql) db.exec(statement)
      insertHistory.run(file.hash, file.folderMillis)
    }

    const violations = db.pragma('foreign_key_check') as unknown[]
    if (violations.length) {
      throw new Error(`외래키 위반이 ${violations.length}건 있어 DB 변경을 취소했습니다.`)
    }
  }).immediate()
}

function createBackup(db: Database.Database, dataDir: string) {
  const backupDir = join(dataDir, 'backups')
  mkdirSync(backupDir, { recursive: true })

  // 빈 파일로 이름을 먼저 차지한다. 이미 있으면 실패하므로 기존 사본을 덮어쓰지 않고,
  // 동시에 실행된 프로세스와 임시 파일을 공유하지도 않는다.
  const target = join(backupDir, `ops-desk-${timestamp(new Date())}.db`)
  closeSync(openSync(target, 'wx'))

  const temporary = `${target}.tmp`
  try {
    db.prepare('VACUUM INTO ?').run(temporary)
    verifyBackup(temporary)
    renameSync(temporary, target)
  }
  catch (error) {
    rmSync(temporary, { force: true })
    rmSync(target, { force: true })
    throw error
  }
}

function verifyBackup(file: string) {
  const copy = new Database(file, { readonly: true })
  try {
    if (copy.pragma('quick_check', { simple: true }) !== 'ok') {
      throw new Error('DB 사본이 손상되어 DB 변경을 중단했습니다.')
    }
  }
  finally {
    copy.close()
  }

  const handle = openSync(file, 'r+')
  try {
    fsyncSync(handle)
  }
  finally {
    closeSync(handle)
  }
}

function timestamp(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}
