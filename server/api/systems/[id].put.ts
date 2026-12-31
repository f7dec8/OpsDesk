import { eq } from 'drizzle-orm'
import { systems } from '../../database/schema'

export default defineEventHandler(async (event) => {
  const input = await readInput(event, systemSchema)
  checkVendor(input.vendorId)
  const system = useDb().update(systems).set(input).where(eq(systems.id, readId(event))).returning().get()
  if (!system) throw createError({ statusCode: 404, message: '시스템을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' })
  return system
})
