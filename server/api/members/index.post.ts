import { members } from '../../database/schema'

export default defineEventHandler(async (event) => {
  const input = await readInput(event, memberSchema)
  setResponseStatus(event, 201)
  return useDb().insert(members).values(input).returning().get()
})
