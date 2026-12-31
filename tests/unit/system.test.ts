import assert from 'node:assert/strict'
import { test } from 'node:test'
import { systemSchema } from '../../shared/utils/system.ts'

const valid = {
  name: '가상 시스템',
  description: '사내 그룹웨어',
  localUrl: 'http://localhost:8080',
  devUrl: 'https://dev.example.com',
  prodUrl: 'https://www.example.com/',
  vendorId: 1,
  endDate: '2027-02-28',
  note: '첫 줄\n둘째 줄',
}

test('올바른 시스템은 공백과 정의하지 않은 항목을 빼고 통과한다', () => {
  assert.deepEqual(systemSchema.parse(valid), valid)
  assert.deepEqual(systemSchema.parse({ ...valid, id: 9, name: ' 가상 시스템 ', devUrl: ' https://dev.example.com ' }), valid)
  const empty = { name: '가', description: '', localUrl: '', devUrl: '', prodUrl: '', vendorId: null, endDate: '', note: '' }
  assert.deepEqual(systemSchema.parse(empty), empty)
})

test('http와 https 주소만 통과한다', () => {
  const longest = `https://example.com/${'a'.repeat(1980)}`
  for (const url of ['http://localhost', 'http://192.0.2.1:8080/app', 'HTTPS://example.com/?a=1&b=@#top', longest]) {
    assert.equal(systemSchema.safeParse({ ...valid, prodUrl: url }).success, true, url)
  }
  const urls = [
    'javascript:alert(1)', 'ftp://example.com', 'example.com', 'localhost:8080', 'http:example.com', 'http://',
    'https://exam ple.com', 'https://example.com/a\nb', 'https://user:password@example.com', 'https://user@example.com',
    'http://example.com:99999',
  ]
  for (const url of urls) {
    for (const [key, label] of [['localUrl', '로컬 URL'], ['devUrl', '개발 URL'], ['prodUrl', '운영 URL']] as const) {
      const issue = systemSchema.safeParse({ ...valid, [key]: url }).error?.issues[0]
      assert.equal(issue?.path[0], key, url)
      assert.equal(issue?.message, `${label}: http:// 또는 https://로 시작하는 주소를 계정 정보 없이 입력하세요.`)
    }
  }
})

test('잘못된 시스템은 위치와 한국어 문구로 거절한다', () => {
  const invalid = '입력 내용이 올바르지 않습니다.'
  const { vendorId: _, ...withoutVendor } = valid
  const cases: [input: unknown, path: string, message: string][] = [
    [{ ...valid, name: ' ' }, 'name', '시스템명을 입력하세요.'],
    [{ ...valid, name: '가'.repeat(101) }, 'name', '시스템명: 100자까지 입력할 수 있습니다.'],
    [{ ...valid, description: '가'.repeat(501) }, 'description', '설명: 500자까지 입력할 수 있습니다.'],
    [{ ...valid, prodUrl: `https://example.com/${'a'.repeat(1981)}` }, 'prodUrl', '운영 URL: 2000자까지 입력할 수 있습니다.'],
    [{ ...valid, prodUrl: null }, 'prodUrl', invalid],
    [{ ...valid, note: '가'.repeat(2001) }, 'note', '비고: 2000자까지 입력할 수 있습니다.'],
    [{ ...valid, endDate: '2027-02-30' }, 'endDate', '종료일이 올바르지 않습니다.'],
    [withoutVendor, 'vendorId', invalid],
    ...[0, -1, 1.5, '1', ''].map((vendorId): [unknown, string, string] => [{ ...valid, vendorId }, 'vendorId', invalid]),
    ...[null, [], 'text'].map((input): [unknown, string, string] => [input, '', invalid]),
  ]
  for (const [input, path, message] of cases) {
    const issue = systemSchema.safeParse(input).error?.issues[0]
    assert.deepEqual([issue?.path.join('.'), issue?.message], [path, message], JSON.stringify(input))
  }
})
