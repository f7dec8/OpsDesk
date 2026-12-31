import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorMessage } from '../../app/utils/error-message.ts'

const failed = '처리하지 못했습니다. 로그를 확인하세요.'
const disconnected = '서버에 연결할 수 없습니다. Ops Desk가 실행 중인지 확인하세요.'

test('4xx는 서버의 문구를, 5xx와 연결 실패는 정해진 문구를 표시한다', () => {
  const cases: [status: number | undefined, data: unknown, message: string][] = [
    [400, { statusCode: 400, message: '이름을 입력하세요.' }, '이름을 입력하세요.'],
    [500, { statusCode: 500, message: 'Server Error' }, failed],
    [503, 'Service Unavailable', failed],
    [404, undefined, failed],
    [undefined, undefined, disconnected],
  ]
  for (const [status, data, message] of cases) {
    const fetchError = { statusCode: status, data, response: status && { status } }
    assert.equal(errorMessage(fetchError), message, `$fetch ${status}`)
    // useFetch가 감싼 형태
    assert.equal(errorMessage({ statusCode: status ?? 500, data, cause: fetchError }), message, `useFetch ${status}`)
  }
})
