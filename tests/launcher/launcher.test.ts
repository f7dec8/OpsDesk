// pnpm package가 만든 ZIP을 임시 폴더에 풀어 실제로 실행한다. 화면을 열지 않으며 실제 업무 데이터는 사용하지 않는다.
import assert from 'node:assert/strict'
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import Database from 'better-sqlite3'
import pkg from '../../package.json' with { type: 'json' }

const zip = join(import.meta.dirname, '..', '..', 'dist', `ops-desk-v${pkg.version}-win-x64.zip`)
const workDir = join(process.env.LOCALAPPDATA!, 'OpsDesk')
const EXIT = { arguments: 2, dataPath: 3, port: 4, server: 6, version: 7 }

// 실제 서버로는 만들기 어려운 상황을 재현한다. 동작은 FAKE_ 환경 변수로 정한다.
const FAKE_SERVER = `
  import { appendFileSync, mkdirSync } from 'node:fs'
  import { createServer } from 'node:http'
  import { join } from 'node:path'
  const { env } = process
  mkdirSync(env.OPSDESK_DATA_DIR, { recursive: true })
  const record = text => appendFileSync(join(env.OPSDESK_DATA_DIR, 'fake.txt'), text + ' ' + process.pid + '\\n')
  record('start')
  setInterval(() => {}, 1000)
  process.stdin.on('end', () => {
    if (env.FAKE_IGNORE_STDIN) return
    setTimeout(() => { record('stop'); process.exit(0) }, Number(env.FAKE_CLOSE_DELAY ?? 0))
  }).resume()
  if (env.FAKE_OUTPUT) {
    const line = 'x'.repeat(1023) + '\\n'
    for (const stream of [process.stdout, process.stderr])
      for (let i = 0; i < 7 * 1024; i++) if (!stream.write(line)) await new Promise(resolve => stream.once('drain', resolve))
  }
  if (!env.FAKE_NO_LISTEN) {
    const body = JSON.stringify({ app: 'ops-desk', version: env.FAKE_VERSION ?? '${pkg.version}', instance: env.FAKE_INSTANCE ?? env.OPSDESK_INSTANCE_ID })
    let requests = 0
    createServer((req, res) => {
      res.end(body)
      if (env.FAKE_EXIT_AFTER && ++requests === Number(env.FAKE_EXIT_AFTER)) setTimeout(() => process.exit(3), 1000)
    }).listen(Number(env.NITRO_PORT), '127.0.0.1')
  }
`

let root: string
let realApp: string
let fakeApp: string
let caseNumber = 0
const children = new Set<ChildProcess>()

before(() => {
  assert.ok(existsSync(zip), '배포 ZIP이 없습니다. 먼저 pnpm package를 실행하세요.')
  root = mkdtempSync(join(tmpdir(), 'ops-desk 런처 시험-'))
  // 한국어가 아닌 Windows의 tar는 인수로 받은 한글 경로를 읽지 못하므로 작업 폴더로 지정한다.
  execFileSync(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-xf', zip], { cwd: root })
  realApp = join(root, 'OpsDesk')
  fakeApp = join(root, 'Fake')
  mkdirSync(join(fakeApp, '.output', 'server'), { recursive: true })
  mkdirSync(join(fakeApp, 'runtime'))
  copyFileSync(join(realApp, 'OpsDesk.exe'), join(fakeApp, 'OpsDesk.exe'))
  copyFileSync(join(realApp, 'runtime', 'node.exe'), join(fakeApp, 'runtime', 'node.exe'))
  writeFileSync(join(fakeApp, '.output', 'server', 'index.mjs'), FAKE_SERVER)
})

after(async () => {
  // 런처를 끝내면 Job Object가 서버도 끝낸다.
  for (const child of children) child.kill()
  await Promise.all([...children].map(child => child.exitCode ?? child.signalCode ?? once(child, 'exit')))
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
})

async function listen(server: Server, port = 0) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

async function newCase() {
  const server = createServer()
  const port = await listen(server)
  server.close()
  await once(server, 'close')
  return { port, dataDir: join(root, `데이터 ${++caseNumber}`) }
}

function run(args: string[], { app = realApp, env = {} }: { app?: string, env?: Record<string, string> } = {}) {
  const child = spawn(join(app, 'OpsDesk.exe'), args, { cwd: tmpdir(), env: { ...process.env, ...env }, stdio: ['pipe', 'ignore', 'pipe'] })
  children.add(child)
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', chunk => stderr += chunk)
  child.stdin.on('error', () => {})
  const closed = once(child, 'close').then(() => {
    children.delete(child)
    return { code: child.exitCode, stderr }
  })
  /** 제한 시간 안에 스스로 끝나는지 확인한다. */
  const exit = async (timeout = 20_000) => {
    const result = await Promise.race([closed, sleep(timeout, undefined, { ref: false })])
    assert.ok(result, `런처가 ${timeout}ms 안에 끝나지 않았습니다.`)
    return result
  }
  return { child, exit, stop: () => { child.stdin.end(); return exit() } }
}

type Case = Awaited<ReturnType<typeof newCase>>
const launch = ({ dataDir, port }: Case, options?: Parameters<typeof run>[1]) =>
  run(['--data-dir', dataDir, '--port', String(port), '--no-browser'], options)

async function health(port: number) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) })
    if (response.status !== 200) return undefined
    return await response.json() as { app: string, version: string, instance: string }
  }
  catch {
    return undefined
  }
}

async function until<T>(check: () => T | Promise<T>, label: string, timeout = 20_000) {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    assert.ok(Date.now() < deadline, `시간 초과: ${label}`)
    await sleep(50)
  }
}

const ready = (port: number) => until(() => health(port), '서버 준비')

function serverPid(port: number) {
  const lines = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' }).split('\n')
  const line = lines.find(text => text.includes(` 127.0.0.1:${port} `) && text.includes('LISTENING'))
  assert.ok(line, `포트 ${port}를 연 프로세스가 없습니다.`)
  return Number(line.trim().split(/\s+/).at(-1))
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  }
  catch {
    return false
  }
}

const fakeRecords = (dataDir: string) => {
  const file = join(dataDir, 'fake.txt')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(line => line.split(' ')) : []
}

describe('런처', { concurrency: 4 }, () => {
  test('오염된 환경에서도 실행되고, 정상 종료하면 서버와 포트가 남지 않는다', async () => {
    const context = await newCase()
    const other = join(root, '사용하면 안 되는 폴더')
    const launcher = launch(context, { env: { NODE_OPTIONS: '--unknown-option', nitro_host: '0.0.0.0', PORT: '1', NITRO_UNIX_SOCKET: 'x', OPSDESK_DATA_DIR: other } })
    const { app, version, instance } = await ready(context.port)
    assert.deepEqual({ app, version }, { app: 'ops-desk', version: pkg.version })
    assert.match(instance, /^[0-9a-f]{32}$/)
    const pid = serverPid(context.port)

    const started = Date.now()
    assert.deepEqual(await launcher.stop(), { code: 0, stderr: '' })
    assert.ok(Date.now() - started < 10_000)
    assert.equal(isAlive(pid), false)
    assert.equal(await health(context.port), undefined)
    assert.ok(existsSync(join(context.dataDir, 'database', 'ops-desk.db')))
    assert.equal(existsSync(join(context.dataDir, 'database', 'ops-desk.db-wal')), false)
    assert.match(readFileSync(join(context.dataDir, 'logs', 'server.log'), 'utf8'), /Listening/)
    assert.equal(existsSync(other), false)
  })

  for (const forced of [false, true]) {
    test(`WAL에만 있는 데이터가 ${forced ? '강제' : '정상'} 종료 후에도 남는다`, async () => {
      const context = await newCase()
      const database = join(context.dataDir, 'database', 'ops-desk.db')
      mkdirSync(join(context.dataDir, 'database'), { recursive: true })
      const source = new Database(join(root, `원본-${forced}.db`))
      source.pragma('journal_mode = WAL')
      source.pragma('wal_autocheckpoint = 0')
      source.exec('CREATE TABLE sample (name TEXT); INSERT INTO sample VALUES (\'가상 데이터\')')
      // 연결을 닫으면 WAL이 합쳐지므로 열어 둔 채로 복사한다.
      copyFileSync(source.name, database)
      copyFileSync(`${source.name}-wal`, `${database}-wal`)
      source.close()

      const first = launch(context)
      await ready(context.port)
      if (forced) {
        const pid = serverPid(context.port)
        first.child.kill()
        await until(() => !isAlive(pid), '서버 종료')
      }
      else {
        assert.equal((await first.stop()).code, 0)
      }
      const second = launch(context)
      await ready(context.port)
      assert.equal((await second.stop()).code, 0)

      const db = new Database(database, { readonly: true })
      assert.equal(db.prepare('SELECT name FROM sample').pluck().get(), '가상 데이터')
      assert.equal(db.pragma('quick_check', { simple: true }), 'ok')
      db.close()
    })
  }

  test('런처를 강제 종료하면 준비 전이라도 서버가 남지 않는다', async () => {
    const real = await newCase()
    const launcher = launch(real)
    await ready(real.port)
    const pid = serverPid(real.port)
    launcher.child.kill()
    await until(() => !isAlive(pid), '서버 종료', 5000)

    const early = await newCase()
    const starting = launch(early, { app: fakeApp, env: { FAKE_NO_LISTEN: '1', FAKE_IGNORE_STDIN: '1' } })
    const [[, fakePid]] = await until(() => {
      const records = fakeRecords(early.dataDir)
      return records.length ? records as [[string, string]] : undefined
    }, '가짜 서버 시작') as [[string, string]]
    starting.child.kill()
    await until(() => !isAlive(Number(fakePid)), '가짜 서버 종료', 5000)
  })

  test('서버만 끝나면 런처가 오류로 끝난다', async () => {
    const context = await newCase()
    const launcher = launch(context)
    await ready(context.port)
    process.kill(serverPid(context.port))
    const { code, stderr } = await launcher.exit()
    assert.equal(code, EXIT.server)
    assert.match(stderr, /server\.log/)
  })

  test('서버가 시작하지 못하면 원인을 알린다', async () => {
    const context = await newCase()
    mkdirSync(context.dataDir)
    writeFileSync(join(context.dataDir, 'database'), '')
    const { code, stderr } = await launch(context).exit()
    assert.equal(code, EXIT.server)
    assert.match(stderr, /시작할 수 없습니다[\s\S]*Error:/)
  })

  test('동시에 여러 번 실행해도 서버는 하나만 있다', async () => {
    const context = await newCase()
    const launchers = Array.from({ length: 5 }, () => launch(context))
    await ready(context.port)
    await until(() => launchers.filter(({ child }) => child.exitCode === 0).length === 4, '나머지 런처 종료')
    const running = launchers.filter(({ child }) => child.exitCode === null)
    assert.equal(running.length, 1)
    const { instance } = await ready(context.port)

    // 포트가 달라도 데이터가 같으면 새 서버를 만들지 않는다. 대소문자와 끝의 \\는 구분하지 않는다.
    const { port } = await newCase()
    assert.deepEqual(await launch({ dataDir: `${context.dataDir.toUpperCase()}\\`, port }).exit(), { code: 0, stderr: '' })
    assert.equal(await health(port), undefined)
    assert.equal((await ready(context.port)).instance, instance)
    assert.equal((await running[0]!.stop()).code, 0)
  })

  test('종료 중에 두 개를 실행하면 이전 서버가 끝난 뒤 하나만 새로 시작한다', async () => {
    const context = await newCase()
    const options = { app: fakeApp, env: { FAKE_CLOSE_DELAY: '2500' } }
    const first = launch(context, options)
    await ready(context.port)
    first.child.stdin.end()
    await sleep(500)
    assert.equal(first.child.exitCode, null)
    const next = [launch(context, options), launch(context, options)]
    assert.equal((await first.exit()).code, 0)
    await ready(context.port)
    await until(() => next.some(({ child }) => child.exitCode === 0), '나머지 런처 종료')
    const running = next.filter(({ child }) => child.exitCode === null)
    assert.equal(running.length, 1)
    assert.deepEqual(fakeRecords(context.dataDir).map(([event]) => event), ['start', 'stop', 'start'])
    assert.equal((await running[0]!.stop()).code, 0)
  })

  test('포트를 다른 서버가 쓰고 있으면 데이터를 만들지 않고 끝난다', async () => {
    const context = await newCase()
    const other = createHttpServer((_, res) => res.end(JSON.stringify({ app: 'ops-desk', version: pkg.version })))
    await listen(other, context.port)
    const { code, stderr } = await launch(context).exit()
    other.close()
    assert.equal(code, EXIT.port)
    assert.match(stderr, new RegExp(String(context.port)))
    assert.equal(existsSync(context.dataDir), false)

    const running = await newCase()
    const launcher = launch(running)
    await ready(running.port)
    const second = { ...await newCase(), port: running.port }
    assert.equal((await launch(second).exit()).code, EXIT.port)
    assert.equal(existsSync(second.dataDir), false)
    assert.equal((await launcher.stop()).code, 0)
  })

  test('업무 데이터 폴더와 네트워크 경로를 거부한다', async () => {
    const existed = existsSync(workDir)
    // 거부가 잘못 동작해도 포트 확인에서 멈추도록 포트를 미리 차지한다.
    const guard = createServer()
    const port = await listen(guard)
    const link = join(root, '링크')
    symlinkSync(process.env.LOCALAPPDATA!, link, 'junction')
    try {
      const paths = [workDir, `${workDir}\\`, workDir.toUpperCase(), workDir.replaceAll('\\', '/'), join(workDir, 'sub', 'data'), join(link, 'OpsDesk'), join(link, 'opsdesk', 'sub'), '\\\\server.example.com\\share\\ops', `\\\\?\\${workDir}`]
      for (const dataDir of paths) {
        assert.equal((await launch({ dataDir, port }).exit()).code, EXIT.dataPath, dataDir)
      }
      assert.equal(existsSync(workDir), existed)
    }
    finally {
      // 링크가 가리키는 실제 폴더를 건드리지 않게 링크만 먼저 지운다.
      rmdirSync(link)
      guard.close()
    }
  })

  test('인수가 잘못되면 데이터를 만들지 않고 끝난다', async () => {
    const existed = existsSync(workDir)
    const { dataDir } = await newCase()
    // 거부가 잘못 동작해 업무 데이터 경로로 실행되어도 포트 확인에서 멈추도록, 전달할 포트와 기본 포트를 모두 차지한다.
    const passed = createServer()
    const port = await listen(passed)
    const guard = createServer()
    // 기본 포트를 이미 다른 프로그램이 쓰고 있으면 그것으로 충분하다.
    await listen(guard, 47831).catch((error: NodeJS.ErrnoException) => assert.equal(error.code, 'EADDRINUSE'))
    const cases = [
      ['--no-browser'],
      ['--no-browser', '--port', String(port)],
      ['--no-browser', '--data-dir', dataDir],
      ['--no-browser', '--data-dir', dataDir, '--port'],
      ['--no-browser', '--data-dir', dataDir, '--port', '80'],
      ['--no-browser', '--data-dir', dataDir, '--port', '70000'],
      ['--no-browser', '--data-dir', dataDir, '--port', 'abc'],
      ['--no-browser', '--data-dir', 'data', '--port', String(port)],
      ['--no-browser', '--data-dir', '\\data', '--port', String(port)],
      ['--no-browser', '--data-dir', dataDir, '--port', String(port), '--unknown'],
    ]
    try {
      for (const args of cases) assert.equal((await run(args).exit()).code, EXIT.arguments, args.join(' '))
    }
    finally {
      passed.close()
      if (guard.listening) guard.close()
    }
    assert.equal(existsSync(dataDir), false)
    assert.equal(existsSync(workDir), existed)
  })

  test('stdin이 닫혀도 끝나지 않는 서버는 강제 종료하고, 다시 실행할 수 있다', async () => {
    const context = await newCase()
    const launcher = launch(context, { app: fakeApp, env: { FAKE_IGNORE_STDIN: '1' } })
    await ready(context.port)
    const pid = serverPid(context.port)
    const started = Date.now()
    assert.equal((await launcher.stop()).code, 0)
    assert.ok(Date.now() - started >= 9500)
    assert.equal(isAlive(pid), false)

    const again = launch(context, { app: fakeApp })
    await ready(context.port)
    assert.equal((await again.stop()).code, 0)
  })

  test('자신이 실행한 서버의 응답만 준비된 것으로 본다', async () => {
    // 준비된 뒤에 끝났는지에 따라 오류 문구가 다르다.
    const own = await launch(await newCase(), { app: fakeApp, env: { FAKE_EXIT_AFTER: '1' } }).exit()
    assert.match(own.stderr, /예기치 않게 끝났습니다/)
    const other = await launch(await newCase(), { app: fakeApp, env: { FAKE_EXIT_AFTER: '1', FAKE_INSTANCE: 'other' } }).exit()
    assert.match(other.stderr, /시작할 수 없습니다/)
    const old = await launch(await newCase(), { app: fakeApp, env: { FAKE_VERSION: '0.0.0' } }).exit()
    assert.equal(old.code, EXIT.version)
  })

  test('로그는 두 개까지만 남고, 기록하지 못해도 서버는 멈추지 않는다', async () => {
    const options = { app: fakeApp, env: { FAKE_OUTPUT: '1' } }
    const limit = 5 * 1024 * 1024 + 4096
    const normal = await newCase()
    const noFolder = await newCase()
    mkdirSync(noFolder.dataDir)
    writeFileSync(join(noFolder.dataDir, 'logs'), '')
    const noRotation = await newCase()
    mkdirSync(join(noRotation.dataDir, 'logs', 'server.previous.log'), { recursive: true })

    for (const context of [normal, noFolder, noRotation]) {
      const launcher = launch(context, options)
      await ready(context.port)
      assert.equal((await launcher.stop()).code, 0)
    }
    for (const name of ['server.log', 'server.previous.log']) {
      assert.ok(statSync(join(normal.dataDir, 'logs', name)).size <= limit, name)
    }
    assert.ok(statSync(join(normal.dataDir, 'logs', 'server.previous.log')).size > 5 * 1024 * 1024)
  })

  test('필요한 파일이 없으면 안내하고 끝난다', async () => {
    const app = join(root, 'Broken')
    mkdirSync(app)
    cpSync(join(realApp, 'OpsDesk.exe'), join(app, 'OpsDesk.exe'))
    const context = await newCase()
    const { code, stderr } = await launch(context, { app }).exit()
    assert.equal(code, 5)
    assert.match(stderr, /압축을 모두/)
    assert.equal(existsSync(context.dataDir), false)
  })
})
