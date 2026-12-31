import { sql } from 'drizzle-orm'

export default defineEventHandler(() => {
  useDb().get(sql`SELECT 1`)
  // 런처가 자신이 실행한 서버인지 확인하는 값. 런처 없이 실행하면 응답에 넣지 않는다.
  const instance = process.env.OPSDESK_INSTANCE_ID
  return { app: 'ops-desk', version: useRuntimeConfig().public.version, ...(instance && { instance }) }
})
