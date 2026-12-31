import { z } from 'zod'
import { INVALID_INPUT, textField } from './validation.ts'

const contactSchema = z.object({
  name: textField('담당자 이름', 50).min(1, '담당자 이름을 입력하세요.'),
  phone: textField('담당자 연락처', 100),
  email: textField('담당자 이메일', 200),
  note: textField('담당자 비고', 500),
}, INVALID_INPUT)

export const vendorSchema = z.object({
  name: textField('업체명', 100).min(1, '업체명을 입력하세요.'),
  duties: textField('담당 업무', 200),
  phone: textField('대표 연락처', 100),
  note: textField('비고', 2000),
  // 빠진 값을 "담당자 없음"으로 받아들이면 수정할 때 기존 담당자가 지워진다.
  contacts: z.array(contactSchema, INVALID_INPUT),
}, INVALID_INPUT)

export type VendorInput = z.infer<typeof vendorSchema>
export type Vendor = VendorInput & { id: number }
