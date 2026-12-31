export default defineEventHandler(async (event) => {
  const input = await readInput(event, vendorSchema)
  setResponseStatus(event, 201)
  return saveVendor(useDb(), input)
})
