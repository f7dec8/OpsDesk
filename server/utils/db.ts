import type Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'

let db: BetterSQLite3Database | undefined

export function setDb(connection: Database.Database) {
  db = drizzle(connection)
}

export function useDb() {
  if (!db) throw new Error('DB가 준비되지 않았습니다.')
  return db
}
