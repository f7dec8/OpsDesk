import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collectLicenses, downloadVerified } from '../../scripts/package.ts'

test('내려받은 파일이나 캐시의 해시가 다르면 중단한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ops-desk-download-'))
  const hash = createHash('sha256').update('node').digest('hex')
  let body = 'changed'
  let requests = 0
  const server = createServer((_, res) => {
    requests++
    res.end(body)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/node.zip`
  const file = join(root, 'cache', 'node.zip')
  try {
    await assert.rejects(downloadVerified(url, hash, file), /SHA-256이 다릅니다/)
    assert.equal(existsSync(file), false)

    body = 'node'
    assert.equal(await downloadVerified(url, hash, file), file)
    assert.equal(await downloadVerified(url, hash, file), file)
    assert.equal(requests, 2)

    writeFileSync(file, 'changed')
    await assert.rejects(downloadVerified(url, hash, file), /SHA-256이 다릅니다/)
  }
  finally {
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('라이선스 원문을 찾지 못한 패키지가 있으면 중단한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'ops-desk-license-'))
  const add = (name: string, files: Record<string, string>) => {
    const path = join(root, name)
    mkdirSync(path)
    for (const [file, text] of Object.entries(files)) writeFileSync(join(path, file), text)
    return { name, version: '1.0.0', license: 'MIT', path }
  }
  try {
    const licensed = add('licensed', { 'LICENSE.md': 'A' })
    const notice = add('notice', { NOTICE: 'B' })
    const code = add('code', { 'license.js': 'C' })
    assert.deepEqual(collectLicenses([licensed], {}, {}), [{ title: 'licensed@1.0.0 (MIT)', text: 'A' }])
    assert.throws(() => collectLicenses([licensed, notice, code], {}, {}), /notice@1\.0\.0 \(MIT\)\n\s+code@1\.0\.0/)
    assert.equal(collectLicenses([licensed, code], {}, { code: '빌드 도구' }).length, 1)
    // 확인한 원문은 그 버전에만 적용한다.
    assert.equal(collectLicenses([code], { 'code@1.0.0': 'vaul-vue.txt' }, {}).length, 1)
    assert.throws(() => collectLicenses([{ ...code, version: '1.0.1' }], { 'code@1.0.0': 'vaul-vue.txt' }, {}), /code@1\.0\.1/)
  }
  finally {
    rmSync(root, { recursive: true, force: true })
  }
})
