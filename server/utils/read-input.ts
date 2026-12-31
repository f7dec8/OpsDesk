import type { H3Event } from 'h3'
import type { ZodType } from 'zod'

/** 요청 본문을 읽고 검증한다. 실패하면 첫 번째 오류의 문구와 함께 400으로 응답한다. */
export async function readInput<T>(event: H3Event, schema: ZodType<T>) {
  const body = await readBody(event).catch(() => {
    throw createError({ statusCode: 400, message: '요청 형식이 올바르지 않습니다.' })
  })
  const result = schema.safeParse(body)
  if (!result.success) throw createError({ statusCode: 400, message: result.error.issues[0]!.message })
  return result.data
}

/** 주소의 id를 읽는다. 양의 정수가 아니면 어떤 데이터와도 일치하지 않는 0을 돌려준다. */
export function readId(event: H3Event) {
  const id = getRouterParam(event, 'id') ?? ''
  return /^[1-9]\d{0,14}$/.test(id) ? Number(id) : 0
}
