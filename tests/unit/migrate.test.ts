import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import Database from 'better-sqlite3'
import { openDatabase } from '../../server/database/migrate.ts'

const BREAK = '--> statement-breakpoint\n'
const CREATE = ['0000_create', [
  'CREATE TABLE parent (id INTEGER PRIMARY KEY);',
  'CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent(id) ON DELETE CASCADE);',
].join(BREAK)] as const
// drizzle-kit이 테이블을 다시 만들 때 생성하는 형태
const REBUILD = ['0001_rebuild', [
  'PRAGMA foreign_keys=OFF;',
  'CREATE TABLE __new_parent (id INTEGER PRIMARY KEY, name TEXT);',
  'INSERT INTO __new_parent (id) SELECT id FROM parent;',
  'DROP TABLE parent;',
  'ALTER TABLE __new_parent RENAME TO parent;',
  'PRAGMA foreign_keys=ON;',
].join(BREAK)] as const
const VIOLATION = ['0001_violation', [
  'ALTER TABLE parent ADD COLUMN name TEXT;',
  'DELETE FROM parent;',
].join(BREAK)] as const
const SQL_ERROR = ['0001_error', [
  'ALTER TABLE parent ADD COLUMN name TEXT;',
  'INSERT INTO missing VALUES (1);',
].join(BREAK)] as const

type Migration = readonly [tag: string, sql: string]

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ops-desk-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const migrations = join(root, 'migrations')
  const dataDir = join(root, 'data')

  return {
    dataDir,
    databaseDir: join(dataDir, 'database'),
    databaseFile: join(dataDir, 'database', 'ops-desk.db'),
    backupDir: join(dataDir, 'backups'),
    open(...list: Migration[]) {
      mkdirSync(join(migrations, 'meta'), { recursive: true })
      for (const [tag, sql] of list) writeFileSync(join(migrations, `${tag}.sql`), sql)
      const entries = list.map(([tag], idx) => ({ idx, tag, when: idx + 1, breakpoints: true }))
      writeFileSync(join(migrations, 'meta', '_journal.json'), JSON.stringify({ entries }))
      return openDatabase(dataDir, migrations)
    },
    openWithoutJournal: () => openDatabase(dataDir, migrations),
  }
}

type Context = ReturnType<typeof setup>

function seed(context: Context) {
  const db = context.open(CREATE)
  db.exec('INSERT INTO parent VALUES (1); INSERT INTO child VALUES (1, 1);')
  db.close()
}

const count = (db: Database.Database, table: string) => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()
const columns = (db: Database.Database, table: string) => (db.pragma(`table_info(${table})`) as { name: string }[]).map(c => c.name)

/** 구조, 데이터, 이력이 모두 seed 직후와 같은지 확인한다. */
function assertUnchanged(context: Context) {
  const db = new Database(context.databaseFile, { readonly: true })
  try {
    assert.deepEqual(columns(db, 'parent'), ['id'])
    assert.equal(count(db, 'parent'), 1)
    assert.equal(count(db, 'child'), 1)
    assert.equal(count(db, '__drizzle_migrations'), 1)
  }
  finally {
    db.close()
  }
}

test('폴더와 DB가 없는 첫 실행: 설정이 적용되고 사본은 없다', (t) => {
  const context = setup(t)
  const db = context.open()
  assert.equal(db.pragma('journal_mode', { simple: true }), 'wal')
  assert.equal(db.pragma('synchronous', { simple: true }), 2)
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
  db.close()
  assert.equal(existsSync(context.backupDir), false)
})

test('테이블을 다시 만들어도 하위 데이터가 남고 외래키가 켜져 있다', (t) => {
  const context = setup(t)
  seed(context)
  const db = context.open(CREATE, REBUILD)
  assert.deepEqual(columns(db, 'parent'), ['id', 'name'])
  assert.equal(count(db, 'child'), 1)
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
  db.close()
})

test('사본은 한 번만 생기고 변경 전 구조와 WAL에만 있던 데이터를 담는다', (t) => {
  const context = setup(t)
  seed(context)
  const live = new Database(context.databaseFile)
  live.pragma('wal_autocheckpoint = 0')
  live.exec('INSERT INTO parent VALUES (2)')
  context.open(CREATE, REBUILD).close()
  live.close()
  context.open(CREATE, REBUILD).close()

  const backups = readdirSync(context.backupDir)
  assert.equal(backups.length, 1)
  assert.match(backups[0]!, /^ops-desk-\d{8}-\d{6}\.db$/)
  const copy = new Database(join(context.backupDir, backups[0]!), { readonly: true })
  assert.deepEqual(columns(copy, 'parent'), ['id'])
  assert.equal(count(copy, 'parent'), 2)
  copy.close()
})

test('외래키 위반이 있으면 모두 되돌린다', (t) => {
  const context = setup(t)
  seed(context)
  assert.throws(() => context.open(CREATE, VIOLATION), /외래키 위반/)
  assertUnchanged(context)
})

test('SQL 오류가 있으면 모두 되돌린다', (t) => {
  const context = setup(t)
  seed(context)
  assert.throws(() => context.open(CREATE, SQL_ERROR), /missing/)
  assertUnchanged(context)
})

test('사본을 만들 수 없으면 DB를 바꾸지 않는다', (t) => {
  const context = setup(t)
  seed(context)
  writeFileSync(context.backupDir, '폴더가 있어야 할 자리에 있는 파일')
  assert.throws(() => context.open(CREATE, REBUILD))
  assertUnchanged(context)
})

test('DB 이력이 파일보다 많으면 열지 않는다', (t) => {
  const context = setup(t)
  context.open(CREATE, REBUILD).close()
  assert.throws(() => context.open(CREATE), /변경 이력/)
})

test('적용된 SQL이 바뀌었거나 순서가 다르면 열지 않는다', (t) => {
  const context = setup(t)
  context.open(CREATE, REBUILD).close()
  assert.throws(() => context.open([CREATE[0], `${CREATE[1]}\n`], REBUILD), /변경 이력/)
  assert.throws(() => context.open(REBUILD, CREATE), /변경 이력/)
})

test('이력 파일이 없으면 열지 않고 DB도 만들지 않는다', (t) => {
  const context = setup(t)
  assert.throws(() => context.openWithoutJournal(), /_journal\.json/)
  assert.equal(existsSync(context.dataDir), false)
})

test('README의 절차로 사본을 복원하고 다시 원래대로 되돌린다', (t) => {
  const context = setup(t)
  seed(context)
  const changed = context.open(CREATE, REBUILD)
  changed.exec('INSERT INTO parent VALUES (2, \'new\')')
  changed.close()

  const setAside = (name: string) => {
    const folder = join(context.dataDir, name)
    mkdirSync(folder)
    for (const file of readdirSync(context.databaseDir)) renameSync(join(context.databaseDir, file), join(folder, file))
    return folder
  }

  const original = setAside('original')
  copyFileSync(join(context.backupDir, readdirSync(context.backupDir)[0]!), context.databaseFile)
  const restored = context.open(CREATE)
  assert.equal(count(restored, 'parent'), 1)
  restored.close()

  setAside('trial')
  for (const file of readdirSync(original)) copyFileSync(join(original, file), join(context.databaseDir, file))
  const reverted = context.open(CREATE, REBUILD)
  assert.equal(count(reverted, 'parent'), 2)
  reverted.close()
})
