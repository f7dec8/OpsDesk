/** 런처가 자신이 연 창을 찾는 제목. launcher/BrowserWindow.cs와 같아야 한다. */
export function windowTitle() {
  // 시험용 실행과 개발 서버의 창을 실제 업무 창과 구분한다.
  return location.port === '47831' ? 'Ops Desk' : `Ops Desk (${location.port})`
}
