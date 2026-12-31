import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isEnded, localDate } from '../../shared/utils/date.ts'
import { memberSchema } from '../../shared/utils/member.ts'

const valid = { name: '가상 인력', phone: '000-0000-0000', endDate: '2027-02-28', note: '첫 줄\n둘째 줄' }

function firstError(input: unknown) {
  return memberSchema.safeParse(input).error?.issues[0]?.message
}

test('올바른 값은 앞뒤 공백과 정의하지 않은 항목을 빼고 통과한다', () => {
  assert.deepEqual(memberSchema.parse(valid), valid)
  assert.deepEqual(
    memberSchema.parse({ id: 9, name: ' 가상 인력 ', phone: ' ', endDate: '', note: '\n메모\n' }),
    { name: '가상 인력', phone: '', endDate: '', note: '메모' },
  )
  assert.equal(firstError({ ...valid, name: '가'.repeat(50), phone: '0'.repeat(100), note: '가'.repeat(2000) }), undefined)
})

test('잘못된 값은 한국어 문구로 거절한다', () => {
  const invalid = '입력 내용이 올바르지 않습니다.'
  const cases: [input: unknown, message: string][] = [
    [{ ...valid, name: ' \n ' }, '이름을 입력하세요.'],
    [{ ...valid, name: '가'.repeat(51) }, '이름: 50자까지 입력할 수 있습니다.'],
    [{ ...valid, phone: '0'.repeat(101) }, '연락처: 100자까지 입력할 수 있습니다.'],
    [{ ...valid, note: '가'.repeat(2001) }, '비고: 2000자까지 입력할 수 있습니다.'],
    ...['2027-02-30', '2027-2-3', '20270203', '2027-02-03T00:00:00Z', 20270203, null, undefined]
      .map((endDate): [unknown, string] => [{ ...valid, endDate }, '철수일이 올바르지 않습니다.']),
    [{ ...valid, name: 1 }, invalid],
    [{ ...valid, phone: null }, invalid],
    [{ ...valid, note: undefined }, invalid],
    ...[null, undefined, [], 'text', 1].map((input): [unknown, string] => [input, invalid]),
  ]
  for (const [input, message] of cases) assert.equal(firstError(input), message, JSON.stringify(input))
})

test('철수일 다음 날부터 철수로 본다', () => {
  assert.equal(isEnded('', '2027-03-01'), false)
  assert.equal(isEnded('2027-03-02', '2027-03-01'), false)
  assert.equal(isEnded('2027-03-01', '2027-03-01'), false)
  assert.equal(isEnded('2027-02-28', '2027-03-01'), true)
})

test('오늘 날짜는 PC의 시간대를 따른다', (t) => {
  const original = process.env.TZ
  t.after(() => {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  })
  process.env.TZ = 'Asia/Seoul'
  // 한국 시간 2027-03-01 오전 8시
  assert.equal(localDate(new Date('2027-02-28T23:00:00Z')), '2027-03-01')
  process.env.TZ = 'UTC'
  assert.equal(localDate(new Date('2027-02-28T23:00:00Z')), '2027-02-28')
})
