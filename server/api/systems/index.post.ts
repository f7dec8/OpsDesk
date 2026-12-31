import { systems } from '../../database/schema'

export default defineEventHandler(async (event) => {
  const input = await readInput(event, systemSchema)
  checkVendor(input.vendorId)
  setResponseStatus(event, 201)
  return useDb().insert(systems).values(input).returning().get()
})
