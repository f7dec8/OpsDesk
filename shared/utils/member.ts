import { z } from 'zod'
import { dateField } from './date.ts'
import { INVALID_INPUT, textField } from './validation.ts'

export const memberSchema = z.object({
  name: textField('이름', 50).min(1, '이름을 입력하세요.'),
  phone: textField('연락처', 100),
  endDate: dateField('철수일'),
  note: textField('비고', 2000),
}, INVALID_INPUT)

export type MemberInput = z.infer<typeof memberSchema>
export type Member = MemberInput & { id: number }
