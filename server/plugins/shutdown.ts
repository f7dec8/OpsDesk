// 런처가 서버의 stdin을 닫으면 종료한다. 요청 마무리와 DB 닫기는 Nitro의 기존 종료 처리가 맡는다.
export default defineNitroPlugin(() => {
  // 다른 실행 방법에서는 stdin이 처음부터 닫혀 있을 수 있으므로 런처가 지정했을 때만 동작한다.
  if (import.meta.dev || process.env.OPSDESK_EXIT_ON_STDIN_END !== '1') return

  const shutdown = () => process.emit('SIGTERM')
  process.stdin.once('end', shutdown).once('error', shutdown).resume()
})
