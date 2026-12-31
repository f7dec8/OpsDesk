import { z } from 'zod'

export const INVALID_INPUT = '입력 내용이 올바르지 않습니다.'

export function textField(label: string, max: number) {
  return z.string(INVALID_INPUT).trim().max(max, `${label}: ${max}자까지 입력할 수 있습니다.`)
}
