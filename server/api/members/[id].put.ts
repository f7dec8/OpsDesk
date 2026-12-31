import { eq } from 'drizzle-orm'
import { members } from '../../database/schema'

export default defineEventHandler(async (event) => {
  const input = await readInput(event, memberSchema)
  const member = useDb().update(members).set(input).where(eq(members.id, readId(event))).returning().get()
  if (!member) throw createError({ statusCode: 404, message: '인력을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' })
  return member
})
