// 빌드한 .output을 임시 폴더로 복사해 실제로 실행한다. 먼저 pnpm build가 필요하다.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import Database from 'better-sqlite3'
import pkg from '../../package.json' with { type: 'json' }
import { UNSUPPORTED_ENV } from '../../server/utils/runtime-env.ts'

const source = join(import.meta.dirname, '..', '..', '.output')
let root: string
let entry: string
let caseNumber = 0

before(() => {
  assert.ok(existsSync(source), '배포본이 없습니다. 먼저 pnpm build를 실행하세요.')
  root = mkdtempSync(join(tmpdir(), 'ops-desk-smoke-'))
  cpSync(source, join(root, 'output'), { recursive: true, dereference: true })
  entry = join(root, 'output', 'server', 'index.mjs')
})

after(() => {
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

async function createEnv() {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const name of UNSUPPORTED_ENV) Reflect.deleteProperty(env, name)
  const port = await freePort()
  const dataDir = join(root, `data-${++caseNumber}`)
  return { port, dataDir, env: { ...env, OPSDESK_DATA_DIR: dataDir, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) } as NodeJS.ProcessEnv }
}

function send(port: number, path: string, options: { method?: string, headers?: Record<string, string> } = {}) {
  return new Promise<{ status: number, body: string, frame: unknown }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, timeout: 5000, ...options }, (res) => {
      let body = ''
      res.setEncoding('utf8').on('data', chunk => body += chunk)
        .on('end', () => resolve({ status: res.statusCode!, body, frame: res.headers['x-frame-options'] }))
    })
    req.on('timeout', () => req.destroy(new Error('응답 시간 초과'))).on('error', reject).end()
  })
}

async function start({ env, port }: Awaited<ReturnType<typeof createEnv>>) {
  // 작업 폴더에 의존하지 않는지 확인하기 위해 배포본 밖에서 실행한다.
  const server = spawn(process.execPath, [entry], { env, cwd: tmpdir(), stdio: ['ignore', 'ignore', 'pipe'] })
  let errors = ''
  server.stderr.setEncoding('utf8').on('data', chunk => errors += chunk)
  const stop = async () => {
    if (server.exitCode !== null || server.signalCode !== null) return
    server.kill()
    await once(server, 'exit')
  }

  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`서버가 시작되지 않았습니다.\n${errors}`)
    try {
      const { status, body } = await send(port, '/api/health')
      if (status === 200) {
        assert.deepEqual(JSON.parse(body), { app: 'ops-desk', version: pkg.version })
        return stop
      }
      errors += `상태 확인 API가 ${status}로 응답했습니다.\n`
      break
    }
    catch (error) {
      if (error instanceof assert.AssertionError) {
        await stop()
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  await stop()
  throw new Error(`서버가 정상으로 응답하지 않습니다.\n${errors}`)
}

test('배포본이 응답하고 요청 검사가 적용된다', async () => {
  const context = await createEnv()
  const stop = await start(context)
  const { port } = context
  try {
    const health = await send(port, '/api/health')
    assert.equal(health.status, 200)
    assert.deepEqual(JSON.parse(health.body), { app: 'ops-desk', version: pkg.version })
    assert.equal(health.frame, 'DENY')

    const page = await send(port, '/')
    assert.equal(page.status, 200)
    assert.equal(page.frame, 'DENY')

    assert.equal((await send(port, '/api/none')).status, 404)
    assert.equal((await send(port, '/api/health', { headers: { Host: `localhost:${port}` } })).status, 200)
    assert.equal((await send(port, '/api/health', { headers: { Host: `example.com:${port}` } })).status, 403)
    assert.equal((await send(port, '/', { headers: { 'Host': 'example.com', 'X-Forwarded-Host': `127.0.0.1:${port}` } })).status, 403)
    assert.equal((await send(port, '/api/none', { method: 'POST' })).status, 403)
    assert.equal((await send(port, '/api/none', { method: 'POST', headers: { Origin: 'https://example.com' } })).status, 403)
    assert.equal((await send(port, '/api/none', { method: 'POST', headers: { Origin: `http://127.0.0.1:${port}` } })).status, 404)
  }
  finally {
    await stop()
  }
})

test('환경 변수가 잘못되면 포트와 DB를 열지 않고 종료 코드 1로 끝난다', async () => {
  const cases: Record<string, string | undefined>[] = [
    { OPSDESK_DATA_DIR: undefined },
    { NITRO_HOST: undefined },
    { NITRO_HOST: '0.0.0.0' },
    { NITRO_PORT: undefined },
    ...UNSUPPORTED_ENV.map(name => ({ [name]: 'x' })),
  ]
  for (const change of cases) {
    const { env, dataDir } = await createEnv()
    for (const [name, value] of Object.entries(change)) {
      if (value === undefined) Reflect.deleteProperty(env, name)
      else env[name] = value
    }
    const result = spawnSync(process.execPath, [entry], { env, encoding: 'utf8', timeout: 10_000 })
    const label = JSON.stringify(change)
    assert.equal(result.status, 1, label)
    assert.match(result.stderr, new RegExp(Object.keys(change)[0]!), label)
    assert.doesNotMatch(result.stdout, /Listening/, label)
    assert.equal(existsSync(dataDir), false, label)
  }
})

test('배포본에 포함된 마이그레이션이 적용되고 다시 실행해도 시작한다', async () => {
  const migrations = join(root, 'output', 'server', 'migrations')
  assert.ok(existsSync(join(migrations, 'meta', '_journal.json')))

  const smoke = join(root, 'output-migration')
  cpSync(join(root, 'output'), smoke, { recursive: true })
  const folder = join(smoke, 'server', 'migrations')
  writeFileSync(join(folder, '0000_smoke.sql'), 'CREATE TABLE smoke (id INTEGER PRIMARY KEY);')
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify({ entries: [{ idx: 0, tag: '0000_smoke', when: 1, breakpoints: true }] }))

  const context = await createEnv()
  const original = entry
  entry = join(smoke, 'server', 'index.mjs')
  try {
    for (let run = 0; run < 2; run++) {
      const stop = await start(context)
      await stop()
    }
  }
  finally {
    entry = original
  }

  const db = new Database(join(context.dataDir, 'database', 'ops-desk.db'))
  assert.equal(db.prepare('SELECT count(*) FROM smoke').pluck().get(), 0)
  assert.equal(db.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get(), 1)
  db.close()
})
