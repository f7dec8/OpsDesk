// 빌드한 .output을 임시 폴더로 복사해 실제로 실행한다. 먼저 pnpm build가 필요하다.
import assert from 'node:assert/strict'
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import Database from 'better-sqlite3'
import pkg from '../../package.json' with { type: 'json' }
import { UNSUPPORTED_ENV, withoutInheritedEnv } from '../../server/utils/runtime-env.ts'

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
  const port = await freePort()
  const dataDir = join(root, `data-${++caseNumber}`)
  return { port, dataDir, env: { ...withoutInheritedEnv(process.env), OPSDESK_DATA_DIR: dataDir, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) } as NodeJS.ProcessEnv }
}

function send(port: number, path: string, { body: content, ...options }: { method?: string, headers?: Record<string, string>, body?: string } = {}) {
  return new Promise<{ status: number, body: string, frame: unknown }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, timeout: 5000, ...options }, (res) => {
      let body = ''
      res.setEncoding('utf8').on('data', chunk => body += chunk)
        .on('end', () => resolve({ status: res.statusCode!, body, frame: res.headers['x-frame-options'] }))
    })
    req.on('timeout', () => req.destroy(new Error('응답 시간 초과'))).on('error', reject).end(content)
  })
}

async function start({ env, port }: Awaited<ReturnType<typeof createEnv>>, stdin: 'ignore' | 'pipe' = 'ignore', nodeArgs: string[] = []) {
  // 작업 폴더에 의존하지 않는지 확인하기 위해 배포본 밖에서 실행한다.
  const server = spawn(process.execPath, [...nodeArgs, entry], { env, cwd: tmpdir(), stdio: [stdin, 'ignore', 'pipe'] })
  let errors = ''
  server.stderr!.setEncoding('utf8').on('data', chunk => errors += chunk)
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
        const instance = env.OPSDESK_INSTANCE_ID
        assert.deepEqual(JSON.parse(body), { app: 'ops-desk', version: pkg.version, ...(instance && { instance }) })
        return { server, stop }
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
  const { stop } = await start(context)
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
      const { stop } = await start(context)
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

/** 화면과 같은 Origin으로 JSON을 주고받는다. */
async function call(port: number, method: string, path: string, input?: unknown) {
  const headers = { 'Origin': `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' }
  const { status, body } = await send(port, path, { method, headers, body: input === undefined ? undefined : JSON.stringify(input) })
  return { status, body: body && JSON.parse(body) }
}

test('인력을 등록, 조회, 수정, 삭제하고 다시 시작해도 남는다', async () => {
  const context = await createEnv()
  const { port } = context
  const headers = { 'Origin': `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' }
  const input = { name: '가상 인력', phone: '000-0000-0000', endDate: '', note: '첫 줄\n"큰따옴표" \'작은따옴표\'; <b>' }

  let { stop } = await start(context)
  try {
    assert.deepEqual(await call(port, 'GET', '/api/members'), { status: 200, body: [] })
    assert.deepEqual(await call(port, 'POST', '/api/members', { ...input, id: 99 }), { status: 201, body: { id: 1, ...input } })
    const second = { name: '가나다', phone: '', endDate: '2027-01-31', note: '' }
    assert.equal((await call(port, 'POST', '/api/members', second)).status, 201)
    const saved = [{ id: 2, ...second }, { id: 1, ...input }]
    assert.deepEqual(await call(port, 'GET', '/api/members'), { status: 200, body: saved })

    // 잘못된 요청은 한국어 문구로 거절하고 데이터를 바꾸지 않는다.
    const raw = ['{bad', 'null', '[]', '"text"', '', JSON.stringify({ ...input, name: 1 }), JSON.stringify({ ...input, name: ' ' }), JSON.stringify({ ...input, endDate: '2027-02-30' })]
    for (const body of raw) {
      for (const [method, path] of [['POST', '/api/members'], ['PUT', '/api/members/1']] as const) {
        const response = await send(port, path, { method, headers, body })
        assert.equal(response.status, 400, `${method} ${body}`)
        assert.match(JSON.parse(response.body).message, /[가-힣]/, `${method} ${body}`)
      }
    }
    for (const id of ['3', '0', '-1', '1.0', '1e0', 'abc', '99999999999999999999']) {
      assert.equal((await call(port, 'PUT', `/api/members/${id}`, input)).status, 404, id)
      assert.equal((await call(port, 'DELETE', `/api/members/${id}`)).status, 404, id)
    }
    const foreign = { ...headers, Origin: 'https://example.com' }
    assert.equal((await send(port, '/api/members', { method: 'POST', headers: foreign, body: JSON.stringify(input) })).status, 403)
    assert.equal((await send(port, '/api/members/1', { method: 'DELETE', headers: foreign })).status, 403)
    assert.deepEqual((await call(port, 'GET', '/api/members')).body, saved)

    const changed = { ...input, name: '수정한 이름', endDate: '2027-03-01' }
    assert.deepEqual(await call(port, 'PUT', '/api/members/1', changed), { status: 200, body: { id: 1, ...changed } })
    assert.deepEqual(await call(port, 'DELETE', '/api/members/2'), { status: 204, body: '' })
    assert.equal((await call(port, 'DELETE', '/api/members/2')).status, 404)

    await stop()
    ;({ stop } = await start(context))
    assert.deepEqual((await call(port, 'GET', '/api/members')).body, [{ id: 1, ...changed }])
  }
  finally {
    await stop()
  }
})

test('업체와 담당자를 함께 등록, 수정, 삭제하고 다시 시작해도 남는다', async () => {
  const context = await createEnv()
  const { port } = context
  const contact = (name: string) => ({ name, phone: '000-0000-0000', note: '첫 줄\n둘째 줄' })
  const first = { name: '나 업체', duties: '그룹웨어', phone: '000-0000-0000', note: '', contacts: [contact('다'), contact('가')] }
  const second = { name: '가 업체', duties: '이메일', phone: '', note: '', contacts: [] }

  let { stop } = await start(context)
  try {
    assert.deepEqual(await call(port, 'GET', '/api/vendors'), { status: 200, body: [] })
    assert.deepEqual(await call(port, 'POST', '/api/vendors', first), { status: 201, body: { id: 1, ...first } })
    assert.deepEqual(await call(port, 'POST', '/api/vendors', second), { status: 201, body: { id: 2, ...second } })
    const saved = [{ id: 2, ...second }, { id: 1, ...first }]
    assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, saved)

    const { contacts: _, ...withoutContacts } = first
    for (const input of [{ ...first, name: '' }, { ...first, contacts: [contact('라'), contact(' ')] }, withoutContacts, null]) {
      for (const [method, path] of [['POST', '/api/vendors'], ['PUT', '/api/vendors/1']] as const) {
        const { status, body } = await call(port, method, path, input)
        assert.equal(status, 400, `${method} ${JSON.stringify(input)}`)
        assert.match(body.message, /[가-힣]/)
      }
    }
    for (const id of ['3', '0', 'abc']) {
      assert.equal((await call(port, 'PUT', `/api/vendors/${id}`, first)).status, 404, id)
      assert.equal((await call(port, 'DELETE', `/api/vendors/${id}`)).status, 404, id)
    }
    const foreign = { 'Origin': 'https://example.com', 'Content-Type': 'application/json' }
    assert.equal((await send(port, '/api/vendors', { method: 'POST', headers: foreign, body: JSON.stringify(first) })).status, 403)
    assert.equal((await send(port, '/api/vendors/1', { method: 'DELETE', headers: foreign })).status, 403)
    assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, saved)

    // 담당자를 빼고, 고치고, 더한다. 다른 업체는 바뀌지 않는다.
    const changed = { ...first, contacts: [{ ...contact('가'), phone: '111-1111-1111' }, contact('나')] }
    assert.deepEqual(await call(port, 'PUT', '/api/vendors/1', changed), { status: 200, body: { id: 1, ...changed } })
    const added = { ...second, contacts: [contact('마'), contact('라')] }
    assert.equal((await call(port, 'PUT', '/api/vendors/2', added)).status, 200)
    await stop()
    ;({ stop } = await start(context))
    assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, [{ id: 2, ...added }, { id: 1, ...changed }])

    // 담당자가 있는 업체를 삭제해도 다른 업체의 담당자는 남는다.
    assert.deepEqual(await call(port, 'DELETE', '/api/vendors/1'), { status: 204, body: '' })
    assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, [{ id: 2, ...added }])
    assert.equal((await call(port, 'PUT', '/api/vendors/2', second)).status, 200)
    assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, [{ id: 2, ...second }])
  }
  finally {
    await stop()
  }
  // 삭제한 업체의 담당자와 비운 담당자가 DB에도 남지 않는다.
  const db = new Database(join(context.dataDir, 'database', 'ops-desk.db'))
  assert.equal(db.prepare('SELECT count(*) FROM vendor_contacts').pluck().get(), 0)
  db.close()
})

test('인력 관리까지만 있던 DB는 사본을 하나 남기고 인력을 유지한다', async () => {
  const old = join(root, 'output-members')
  cpSync(join(root, 'output'), old, { recursive: true })
  const journalFile = join(old, 'server', 'migrations', 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'))
  writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }))

  const context = await createEnv()
  const { port } = context
  const member = { name: '가상 인력', phone: '', endDate: '', note: '' }
  const original = entry
  entry = join(old, 'server', 'index.mjs')
  try {
    const { stop } = await start(context)
    try {
      assert.equal((await call(port, 'POST', '/api/members', member)).status, 201)
      assert.equal((await call(port, 'GET', '/api/vendors')).status, 500)
    }
    finally {
      await stop()
    }
  }
  finally {
    entry = original
  }

  for (let run = 0; run < 2; run++) {
    const { stop } = await start(context)
    try {
      assert.deepEqual((await call(port, 'GET', '/api/members')).body, [{ id: 1, ...member }])
      assert.deepEqual((await call(port, 'GET', '/api/vendors')).body, [])
    }
    finally {
      await stop()
    }
    assert.equal(readdirSync(join(context.dataDir, 'backups')).length, 1)
  }
})

test('업무 테이블이 없던 DB는 사본을 하나 남기고 옮겨진다', async () => {
  const old = join(root, 'output-old')
  cpSync(join(root, 'output'), old, { recursive: true })
  writeFileSync(join(old, 'server', 'migrations', 'meta', '_journal.json'), JSON.stringify({ entries: [] }))

  const context = await createEnv()
  const original = entry
  entry = join(old, 'server', 'index.mjs')
  try {
    await (await start(context)).stop()
  }
  finally {
    entry = original
  }
  const backups = join(context.dataDir, 'backups')
  assert.equal(existsSync(backups), false)

  for (let run = 0; run < 2; run++) {
    const { stop } = await start(context)
    try {
      assert.equal((await send(context.port, '/api/members')).body, '[]')
    }
    finally {
      await stop()
    }
    assert.equal(readdirSync(backups).length, 1)
  }
  const backup = new Database(join(backups, readdirSync(backups)[0]!), { readonly: true })
  assert.equal(backup.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'members'").pluck().get(), 0)
  backup.close()
})

/** 10초 안에 스스로 끝나는지 확인한다. */
async function waitForExit(server: ChildProcess) {
  if (server.exitCode === null) await once(server, 'exit', { signal: AbortSignal.timeout(10_000) })
  return server.exitCode
}

test('런처가 stdin을 닫으면 DB를 닫고 정상으로 끝난다', async () => {
  const context = await createEnv()
  Object.assign(context.env, { OPSDESK_EXIT_ON_STDIN_END: '1', OPSDESK_INSTANCE_ID: 'smoke' })
  const { server, stop } = await start(context, 'pipe')
  const database = join(context.dataDir, 'database', 'ops-desk.db')
  try {
    assert.ok(existsSync(`${database}-wal`))
    server.stdin!.end()
    assert.equal(await waitForExit(server), 0)
    assert.ok(existsSync(database))
    assert.equal(existsSync(`${database}-wal`), false)
  }
  finally {
    await stop()
  }
})

test('시작하기 전에 stdin이 닫혀 있어도 정상으로 끝난다', async () => {
  const { env, dataDir } = await createEnv()
  env.OPSDESK_EXIT_ON_STDIN_END = '1'
  const server = spawn(process.execPath, [entry], { env, stdio: ['pipe', 'ignore', 'inherit'] })
  server.stdin.end()
  try {
    assert.equal(await waitForExit(server), 0)
    assert.ok(existsSync(join(dataDir, 'database', 'ops-desk.db')))
    assert.equal(existsSync(join(dataDir, 'database', 'ops-desk.db-wal')), false)
  }
  finally {
    server.kill()
  }
})

test('처리 중인 요청은 응답을 마친 뒤 끝난다', async () => {
  // 배포본에는 오래 걸리는 API가 없으므로 ?slow가 붙은 요청의 응답만 늦춘다.
  const slow = join(root, 'slow.mjs')
  writeFileSync(slow, `
    import { Server } from 'node:http'
    const emit = Server.prototype.emit
    Server.prototype.emit = function (name, req, res) {
      if (name === 'request' && req.url.endsWith('?slow')) {
        const end = res.end
        res.end = (...args) => { setTimeout(() => end.apply(res, args), 1000); return res }
        process.stderr.write('SLOW')
      }
      return emit.apply(this, arguments)
    }
  `)
  const context = await createEnv()
  context.env.OPSDESK_EXIT_ON_STDIN_END = '1'
  const { server, stop } = await start(context, 'pipe', ['--import', pathToFileURL(slow).href])
  try {
    let finished = false
    const response = send(context.port, '/api/health?slow').finally(() => finished = true)
    while (!String((await once(server.stderr!, 'data'))[0]).includes('SLOW'));
    server.stdin!.end()
    assert.equal(finished, false)
    assert.equal((await response).status, 200)
    assert.equal(await waitForExit(server), 0)
  }
  finally {
    await stop()
  }
})

test('런처의 변수가 없으면 stdin이 닫혀도 계속 실행된다', async () => {
  const context = await createEnv()
  const { server, stop } = await start(context, 'pipe')
  try {
    server.stdin!.end()
    await new Promise(resolve => setTimeout(resolve, 1000))
    assert.equal(server.exitCode, null)
    assert.equal((await send(context.port, '/api/health')).status, 200)
  }
  finally {
    await stop()
  }
})
