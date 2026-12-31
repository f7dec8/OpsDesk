export default defineEventHandler(async (event) => {
  const input = await readInput(event, vendorSchema)
  const vendor = saveVendor(useDb(), input, readId(event))
  if (!vendor) throw createError({ statusCode: 404, message: '업체를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' })
  return vendor
})
