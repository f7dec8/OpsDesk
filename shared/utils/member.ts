import { z } from 'zod'

const INVALID = '입력 내용이 올바르지 않습니다.'
const INVALID_END_DATE = '철수일이 올바르지 않습니다.'
const text = (label: string, max: number) => z.string(INVALID).trim().max(max, `${label}: ${max}자까지 입력할 수 있습니다.`)

export const memberSchema = z.object({
  name: text('이름', 50).min(1, '이름을 입력하세요.'),
  phone: text('연락처', 100),
  endDate: z.union([z.literal(''), z.iso.date(INVALID_END_DATE)], INVALID_END_DATE),
  note: text('비고', 2000),
}, INVALID)

export type MemberInput = z.infer<typeof memberSchema>
export type Member = MemberInput & { id: number }

/** PC 시간대의 날짜(YYYY-MM-DD). toISOString()은 UTC라서 한국에서는 오전 9시 전에 하루가 어긋난다. */
export function localDate(now = new Date()) {
  const pad = (value: number, length: number) => String(value).padStart(length, '0')
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`
}

/** 철수일은 마지막 근무일이므로 다음 날부터 철수로 본다. */
export function isRetired(endDate: string, today = localDate()) {
  return endDate !== '' && endDate < today
}
