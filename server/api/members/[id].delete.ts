import { eq } from 'drizzle-orm'
import { members } from '../../database/schema'

export default defineEventHandler((event) => {
  const { changes } = useDb().delete(members).where(eq(members.id, readId(event))).run()
  if (!changes) throw createError({ statusCode: 404, message: '인력을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' })
  return null
})
