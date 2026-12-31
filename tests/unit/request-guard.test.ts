import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isAllowedRequest } from '../../server/utils/request-guard.ts'

const PORT = 47831
const check = (method: string, host?: string, origin?: string) => isAllowedRequest({ method, host, origin }, PORT)

test('로컬 주소의 조회 요청은 Origin 없이 허용한다', () => {
  assert.equal(check('GET', '127.0.0.1:47831'), true)
  assert.equal(check('HEAD', 'localhost:47831'), true)
})

test('Host가 없거나 다르면 조회도 거부한다', () => {
  for (const host of [undefined, '', '127.0.0.1', 'localhost', 'localhost:3000', 'example.com:47831', '127.0.0.1:47831.example.com', '[::1]:47831']) {
    assert.equal(check('GET', host), false, String(host))
  }
})

test('변경 요청은 Origin이 Host와 정확히 같을 때만 허용한다', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assert.equal(check(method, 'localhost:47831', 'http://localhost:47831'), true, method)
    for (const origin of [undefined, 'null', 'http://localhost:3000', 'http://127.0.0.1:47831', 'https://localhost:47831', 'https://example.com']) {
      assert.equal(check(method, 'localhost:47831', origin), false, `${method} ${origin}`)
    }
  }
})
