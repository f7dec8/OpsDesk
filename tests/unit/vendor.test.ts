import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { openDatabase } from '../../server/database/migrate.ts'
import { listVendors, saveVendor } from '../../server/utils/vendors.ts'
import { vendorSchema } from '../../shared/utils/vendor.ts'

const contact = { name: '가상 담당자', phone: '000-0000-0000', email: 'contact@example.com', note: '' }
const valid = { name: '가상 업체', duties: '그룹웨어', phone: '', note: '첫 줄\n둘째 줄', contacts: [contact] }

test('올바른 업체는 공백과 정의하지 않은 항목을 빼고 통과한다', () => {
  assert.deepEqual(vendorSchema.parse(valid), valid)
  assert.deepEqual(vendorSchema.parse({ ...valid, contacts: [] }).contacts, [])
  assert.deepEqual(
    vendorSchema.parse({ ...valid, id: 9, name: ' 가상 업체 ', contacts: [{ ...contact, id: 9, name: ' 가상 담당자 ' }] }),
    valid,
  )
})

test('잘못된 업체와 담당자는 위치와 한국어 문구로 거절한다', () => {
  const invalid = '입력 내용이 올바르지 않습니다.'
  const withContact = (change: object) => ({ ...valid, contacts: [contact, { ...contact, ...change }] })
  const { contacts: _, ...withoutContacts } = valid
  const cases: [input: unknown, path: string, message: string][] = [
    [{ ...valid, name: ' ' }, 'name', '업체명을 입력하세요.'],
    [{ ...valid, name: '가'.repeat(101) }, 'name', '업체명: 100자까지 입력할 수 있습니다.'],
    [{ ...valid, duties: '가'.repeat(201) }, 'duties', '담당 업무: 200자까지 입력할 수 있습니다.'],
    [{ ...valid, phone: '0'.repeat(101) }, 'phone', '대표 연락처: 100자까지 입력할 수 있습니다.'],
    [{ ...valid, note: '가'.repeat(2001) }, 'note', '비고: 2000자까지 입력할 수 있습니다.'],
    [withContact({ name: ' ' }), 'contacts.1.name', '담당자 이름을 입력하세요.'],
    [withContact({ name: '가'.repeat(51) }), 'contacts.1.name', '담당자 이름: 50자까지 입력할 수 있습니다.'],
    [withContact({ phone: '0'.repeat(101) }), 'contacts.1.phone', '담당자 연락처: 100자까지 입력할 수 있습니다.'],
    [withContact({ email: 'a'.repeat(201) }), 'contacts.1.email', '담당자 이메일: 200자까지 입력할 수 있습니다.'],
    [withContact({ email: undefined }), 'contacts.1.email', invalid],
    [withContact({ note: '가'.repeat(501) }), 'contacts.1.note', '담당자 비고: 500자까지 입력할 수 있습니다.'],
    [withContact({ phone: 1 }), 'contacts.1.phone', invalid],
    [{ ...valid, contacts: [null] }, 'contacts.0', invalid],
    [withoutContacts, 'contacts', invalid],
    ...[null, {}, '담당자'].map((contacts): [unknown, string, string] => [{ ...valid, contacts }, 'contacts', invalid]),
    ...[null, [], 'text'].map((input): [unknown, string, string] => [input, '', invalid]),
  ]
  for (const [input, path, message] of cases) {
    const issue = vendorSchema.safeParse(input).error?.issues[0]
    assert.deepEqual([issue?.path.join('.'), issue?.message], [path, message], JSON.stringify(input))
  }
})

test('저장 도중 실패하면 업체와 담당자가 모두 원래대로 남는다', (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'ops-desk-test-'))
  const connection = openDatabase(dataDir, join(import.meta.dirname, '../../server/database/migrations'))
  t.after(() => {
    connection.close()
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
  })
  const db = drizzle(connection)
  saveVendor(db, valid)
  const before = listVendors(db)
  assert.deepEqual(before, [{ id: 1, ...valid }])

  // 기존 담당자를 지운 뒤 다시 등록하는 단계에서 오류를 낸다.
  connection.exec(`CREATE TRIGGER fail BEFORE INSERT ON vendor_contacts WHEN NEW.name = '실패'
    BEGIN SELECT RAISE(ABORT, '시험용 오류'); END`)
  const failing = { ...valid, name: '바뀐 업체', contacts: [{ ...contact, name: '새 담당자' }, { ...contact, name: '실패' }] }
  assert.throws(() => saveVendor(db, failing, 1), /시험용 오류/)
  assert.throws(() => saveVendor(db, failing), /시험용 오류/)
  assert.deepEqual(listVendors(db), before)
})
