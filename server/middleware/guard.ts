export default defineEventHandler((event) => {
  setResponseHeader(event, 'X-Frame-Options', 'DENY')

  const port = import.meta.dev ? DEV_PORT : Number(process.env.NITRO_PORT)
  const request = {
    method: event.method,
    host: getRequestHeader(event, 'host'),
    origin: getRequestHeader(event, 'origin'),
  }
  if (!isAllowedRequest(request, port)) {
    throw createError({ statusCode: 403, message: '허용되지 않은 요청입니다.' })
  }
})
