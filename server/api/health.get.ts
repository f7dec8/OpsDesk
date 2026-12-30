import { sql } from 'drizzle-orm'

export default defineEventHandler(() => {
  useDb().get(sql`SELECT 1`)
  return { app: 'ops-desk', version: useRuntimeConfig().public.version }
})
