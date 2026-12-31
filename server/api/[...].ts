// 이 파일이 없으면 없는 API 주소에 화면 HTML이 200으로 반환된다.
export default defineEventHandler(() => {
  throw createError({ statusCode: 404, message: '요청한 API를 찾을 수 없습니다.' })
})
