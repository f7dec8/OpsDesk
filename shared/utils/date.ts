import { z } from 'zod'

/** 날짜(YYYY-MM-DD) 또는 빈 값 */
export function dateField(label: string) {
  const message = `${label}이 올바르지 않습니다.`
  return z.union([z.literal(''), z.iso.date(message)], message)
}

/** PC 시간대의 날짜(YYYY-MM-DD). toISOString()은 UTC라서 한국에서는 오전 9시 전에 하루가 어긋난다. */
export function localDate(now = new Date()) {
  const pad = (value: number, length: number) => String(value).padStart(length, '0')
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`
}

/** 철수일과 종료일은 마지막 날이므로 다음 날부터 끝난 것으로 본다. */
export function isEnded(endDate: string, today = localDate()) {
  return endDate !== '' && endDate < today
}
