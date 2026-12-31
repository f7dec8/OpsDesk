import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRuntimeEnv, UNSUPPORTED_ENV, withoutInheritedEnv } from '../../server/utils/runtime-env.ts'

const valid = { OPSDESK_DATA_DIR: 'C:\\temp\\ops-desk', NITRO_HOST: '127.0.0.1', NITRO_PORT: '47831' }

test('올바른 값을 돌려준다', () => {
  assert.deepEqual(readRuntimeEnv(valid), { dataDir: 'C:\\temp\\ops-desk', port: 47831 })
})

for (const value of [undefined, '', 'data', '.\\data', 'C:data', '\\OpsDesk', '/OpsDesk']) {
  test(`데이터 경로 거부: ${value}`, () => {
    assert.throws(() => readRuntimeEnv({ ...valid, OPSDESK_DATA_DIR: value }), /OPSDESK_DATA_DIR/)
  })
}

test('드라이브와 네트워크 공유의 절대 경로를 허용한다', () => {
  for (const value of ['D:/ops', '\\\\server\\share\\ops']) {
    assert.equal(readRuntimeEnv({ ...valid, OPSDESK_DATA_DIR: value }).dataDir, value)
  }
})

for (const value of [undefined, '', '0.0.0.0', 'localhost', '::1']) {
  test(`호스트 거부: ${value}`, () => {
    assert.throws(() => readRuntimeEnv({ ...valid, NITRO_HOST: value }), /NITRO_HOST/)
  })
}

for (const value of [undefined, '', '80', '1023', '65536', '47831.5', '0x2000', 'abc']) {
  test(`포트 거부: ${value}`, () => {
    assert.throws(() => readRuntimeEnv({ ...valid, NITRO_PORT: value }), /NITRO_PORT/)
  })
}

for (const name of UNSUPPORTED_ENV) {
  test(`지원하지 않는 변수 거부: ${name}`, () => {
    assert.throws(() => readRuntimeEnv({ ...valid, [name]: 'x' }), new RegExp(name))
  })
}

test('물려받으면 안 되는 변수를 대소문자와 관계없이 뺀다', () => {
  const env = { Path: 'C:\\temp', OPSDESK_INSTANCE_ID: 'a', opsdesk_exit_on_stdin_end: '1', Nitro_Ssl_Key: 'x' }
  assert.deepEqual(withoutInheritedEnv(env), { Path: 'C:\\temp' })
})
