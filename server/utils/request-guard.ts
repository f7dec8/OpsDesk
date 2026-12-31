interface RequestInfo {
  method: string
  host: string | undefined
  origin: string | undefined
}

/** 다른 웹사이트가 브라우저를 통해 이 서버를 호출하는 것을 막는다. */
export function isAllowedRequest({ method, host, origin }: RequestInfo, port: number) {
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false
  return method === 'GET' || method === 'HEAD' || origin === `http://${host}`
}
