interface ApiError {
  response?: { status: number }
  data?: { message?: string }
  cause?: ApiError
}

/**
 * API 오류를 화면에 표시할 문구로 바꾼다.
 * useFetch의 오류는 원래 오류를 cause에 담고 연결 실패도 상태 코드 500으로 바꾸므로, 응답이 있었는지로 구분한다.
 */
export function errorMessage(error: unknown) {
  const { response, data, cause } = error as ApiError
  const status = (response ?? cause?.response)?.status
  if (!status) return '서버에 연결할 수 없습니다. Ops Desk가 실행 중인지 확인하세요.'
  if (status >= 500 || !data?.message) return '처리하지 못했습니다. 로그를 확인하세요.'
  return data.message
}
