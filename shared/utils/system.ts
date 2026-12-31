import { z } from 'zod'
import { dateField } from './date.ts'
import { INVALID_INPUT, textField } from './validation.ts'

/** 목록에서 링크로 열기 때문에 http(s) 주소만 받는다. */
function isWebUrl(value: string) {
  // URL만 쓰면 'http:example.com'도 통과하므로 시작 부분과 공백을 먼저 확인한다.
  if (!/^https?:\/\/\S+$/i.test(value)) return false
  const url = URL.parse(value)
  return url !== null && !url.username && !url.password
}

function urlField(label: string) {
  return textField(label, 2000).refine(
    value => value === '' || isWebUrl(value),
    `${label}: http:// 또는 https://로 시작하는 주소를 계정 정보 없이 입력하세요.`,
  )
}

export const systemSchema = z.object({
  name: textField('시스템명', 100).min(1, '시스템명을 입력하세요.'),
  description: textField('설명', 500),
  localUrl: urlField('로컬 URL'),
  devUrl: urlField('개발 URL'),
  prodUrl: urlField('운영 URL'),
  // 빠진 값을 "업체 없음"으로 받아들이면 수정할 때 기존 지정이 지워진다.
  vendorId: z.int(INVALID_INPUT).positive(INVALID_INPUT).nullable(),
  endDate: dateField('종료일'),
  note: textField('비고', 2000),
}, INVALID_INPUT)

export type SystemInput = z.infer<typeof systemSchema>
export type System = SystemInput & { id: number }
