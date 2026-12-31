# 공통 영역 설계

- 작성: Claude, 2026-12-31
- 상태: 구현과 Codex 검증 완료 (2026-12-31), CI 실행과 사용자 확인 대기
- 근거: [기획 검토](../00-project/review.md)의 확정 사항

"시제품 확인"이라고 적은 내용은 임시 프로젝트에서 Node.js 26.15.1로 실제 동작을 확인한 것이다.

## 1. 범위

**포함**
- Nuxt 프로젝트 구성, 레이아웃, 테마, 빈 대시보드
- 데이터 경로, SQLite 연결, 마이그레이션 실행기와 사전 사본
- 요청 검사, 기본 오류 처리, 상태 확인 API
- 자동 테스트와 GitHub Actions 검사

**제외**
- 업무 테이블, 업무 메뉴, 등록·수정·삭제 화면
- 런처와 릴리즈 자동화 ([launcher.md](launcher.md)에서 별도 설계)
- 첨부파일, SSH, 엑셀, 로그 파일, 설정 화면
- ESLint, 입력 검증 라이브러리(zod), 차트. 필요한 기능이 생길 때 검토한다.

## 2. 기술 구성

| 패키지 | 버전 | 구분 |
|---|---|---|
| Node.js | 26.15.1 이상 27 미만 | 런타임 |
| pnpm | 12.31.0 | `packageManager`로 고정 |
| nuxt | 4.7.1 | dependencies |
| @nuxt/ui | 4.13.3 | dependencies |
| tailwindcss | 4.3.5 | dependencies |
| @iconify-json/lucide | 1.2.170 | dependencies |
| better-sqlite3 | 13.2.0 | dependencies |
| drizzle-orm | 0.45.4 | dependencies |
| drizzle-kit | 0.31.11 | devDependencies |
| typescript | 6.0.3 | devDependencies |
| vue-tsc | 3.4.5 | devDependencies |
| @types/better-sqlite3, @types/node | 설치 시점의 호환 버전 | devDependencies |

- 버전은 범위 기호 없이 정확히 적고 `pnpm-lock.yaml`을 커밋한다.
- `engines.node`는 `>=26.15.1 <27`로 한다. 26.15.0 이하에는 치명적 취약점이 있다.
- 구현 시점에 더 새로운 안정 버전이 있으면 올릴 수 있다. 올린 뒤 10장의 완료 기준을 통과하지 못하면 위 버전을 사용한다.
- 테스트는 Node.js 내장 `node --test`를 사용한다. 별도 테스트 라이브러리를 설치하지 않는다.
- pnpm은 패키지 설치 스크립트를 차단하고 오류로 처리한다. `pnpm-workspace.yaml`에 다음만 적는다. pnpm 설정 파일일 뿐 Workspace 기능을 쓰는 것은 아니다. 이 설정으로 설치, 빌드, 실행이 모두 되는 것을 시제품에서 확인했다.

```yaml
allowBuilds:
  esbuild: false
  vue-demi: false
```

## 3. 디렉터리

    ops-desk/
    ├── .github/workflows/ci.yml
    ├── app/
    │   ├── app.vue
    │   ├── app.config.ts
    │   ├── error.vue
    │   ├── assets/css/main.css
    │   ├── layouts/default.vue
    │   └── pages/index.vue
    ├── server/
    │   ├── api/health.get.ts
    │   ├── api/[...].ts
    │   ├── database/
    │   │   ├── migrate.ts        DB 열기, 사본, 마이그레이션
    │   │   ├── schema.ts         업무 테이블 정의 (지금은 비어 있음)
    │   │   └── migrations/       drizzle-kit이 생성
    │   ├── middleware/guard.ts
    │   ├── plugins/database.ts
    │   ├── plugins/shutdown.ts   런처가 실행했을 때의 종료 처리
    │   └── utils/
    │       ├── db.ts             DB 연결 보관과 useDb()
    │       ├── request-guard.ts  요청 허용 판단 (순수 함수)
    │       └── runtime-env.ts    실행 환경 값 확인 (순수 함수)
    ├── scripts/start-local.ts
    ├── tests/
    ├── .gitattributes
    ├── .gitignore
    ├── drizzle.config.ts
    ├── nuxt.config.ts
    ├── package.json
    ├── pnpm-workspace.yaml
    └── tsconfig.json

`components`, `composables`, `shared`, `server/services`는 넣을 코드가 생길 때 만든다. 테스트가 직접 불러오는 파일(`migrate.ts`, `request-guard.ts`, `runtime-env.ts`)은 Nuxt 자동 import와 별칭을 쓰지 않는다.

## 4. 실행 환경과 데이터 경로

### 배포본

서버는 실제 데이터 경로를 스스로 추측하지 않는다. 실행하는 쪽(나중에는 런처)이 환경 변수로 전달한다.

| 변수 | 값 | 없거나 잘못되었을 때 |
|---|---|---|
| `OPSDESK_DATA_DIR` | 드라이브나 네트워크 공유를 포함한 절대 경로. `\OpsDesk`처럼 드라이브가 없으면 거부. 런처는 `%LOCALAPPDATA%\OpsDesk`를 전달 | 시작 중단 |
| `NITRO_HOST` | `127.0.0.1` | 시작 중단 |
| `NITRO_PORT` | 1024~65535의 정수. 런처는 `47831`을 전달 | 시작 중단 |
| `NITRO_UNIX_SOCKET`, `NITRO_SSL_CERT`, `NITRO_SSL_KEY` | 지원하지 않음 | 하나라도 값이 있으면 시작 중단 |

- 경로가 빠졌을 때 실제 업무 경로로 넘어가지 않으므로, 배포본을 시험하다가 업무 DB를 여는 일을 막는다.
- `NITRO_HOST`를 지정하지 않으면 Nitro는 모든 네트워크(`0.0.0.0`)에 서버를 연다. 시제품에서 확인했다. 따라서 값이 정확히 `127.0.0.1`이 아니면 시작하지 않는다.
- 소켓이나 인증서 변수가 남아 있으면 Nitro가 지정한 HTTP 포트 대신 소켓이나 HTTPS로 열린다. 이 앱은 둘 다 지원하지 않으므로 거부한다.
- 이 검사는 `plugins/database.ts`에서 DB를 열기 전에 한다. Nitro 플러그인은 포트를 열기 전에 실행되며, 여기서 예외가 나면 프로세스가 종료 코드 1로 끝난다.

### 개발 서버

- `import.meta.dev`일 때는 환경 변수를 무시하고 항상 저장소의 `.data/`를 사용한다. 개발 중에는 업무 DB를 열 방법이 없다.
- 주소와 포트는 `pnpm dev` 명령에 직접 적는다: `nuxt dev --host 127.0.0.1 --port 47833 --strictPort`. 실제 프로그램(`47831`)과 같은 PC에서 함께 쓸 수 있게 포트를 다르게 둔다. Nuxt는 `nuxt.config.ts`의 `devServer`보다 `HOST`, `PORT` 같은 환경 변수를 우선하므로 설정 파일만으로는 고정되지 않는다. 시제품에서 `HOST=0.0.0.0`을 준 상태로 비교했고, 옵션을 직접 적었을 때만 `127.0.0.1`의 지정한 포트로 열렸다.
- `--strictPort`는 포트가 사용 중일 때 다른 포트로 바꾸지 않게 한다. 같은 프로젝트의 개발 서버가 이미 실행 중이면 Nuxt가 기존 서버를 끝내고 새로 시작한다.

### 배포본 로컬 확인

`scripts/start-local.ts`는 `.data-preview/`와 포트 `47832`를 지정해 `.output/server/index.mjs`를 자식 프로세스로 실행한다. 부모 환경에 있는 지원하지 않는 변수 세 개와 런처 전용 변수(`OPSDESK_EXIT_ON_STDIN_END`, `OPSDESK_INSTANCE_ID`)는 전달하지 않는다. 빌드 결과를 눈으로 확인할 때 사용한다.

`.data/`와 `.data-preview/`는 `.gitignore`에 넣는다.

## 5. 데이터베이스

### 연결

- 파일: `<데이터 경로>/database/ops-desk.db`
- `journal_mode = WAL`, `synchronous = FULL`, `foreign_keys = ON`
- better-sqlite3는 WAL에서 기본으로 `synchronous = NORMAL`을 쓴다. 이 값에서는 정전이나 운영체제 장애 때 방금 저장한 내용이 사라질 수 있어 `FULL`을 명시한다.
- Nitro 플러그인은 비동기 작업을 기다리지 않는다. DB 열기, 사본, 마이그레이션은 모두 동기 함수로 처리해 포트를 열기 전에 끝낸다.
- 연결은 프로세스당 하나만 만든다. `useDb()`가 Drizzle 인스턴스를 돌려준다.
- Nitro `close` 훅에서 연결을 닫는다.

### 마이그레이션 생성과 배포

- `schema.ts`를 고친 뒤 `pnpm db:generate --name <설명>`으로 SQL을 만들고, 생성된 SQL을 검토해 커밋한다.
- Phase 1에는 테이블이 없다. `schema.ts`는 `export {}`이고, `drizzle-kit generate`가 만드는 빈 이력 파일(`meta/_journal.json`)을 커밋한다. 시제품에서 이 상태에서 첫 테이블을 추가할 수 있음을 확인했다.
- 빌드 시 `nitro.hooks.compiled`에서 `server/database/migrations`를 `.output/server/migrations`로 복사한다. 배포본은 `dirname(process.argv[1])/migrations`에서, 개발 서버는 저장소에서 읽는다.
- 이력 파일이 없으면 시작을 중단한다. 조용히 건너뛰면 배포 누락을 알 수 없다.
- `.gitattributes`에 `* text=auto eol=lf`를 적는다. 이력은 SQL 파일의 해시로 비교하는데, Git이 줄바꿈을 CRLF로 바꾸면 해시가 달라진다.
- Drizzle의 `migrate()`, `drizzle-kit migrate`, `drizzle-kit push`는 사용하지 않는다. 사본과 커밋 전 검사를 거치지 않는다.

### 실행 순서

`openDatabase(dataDir, migrationsFolder)`가 다음을 순서대로 처리한다.

1. `drizzle-orm/migrator`의 `readMigrationFiles()`로 파일을 읽는다.
2. DB 파일이 이미 있는지 기록하고, `database/` 폴더가 없으면 만든 뒤 DB를 연다. 이어서 아래 `pending()`으로 적용할 목록을 구한다.
3. 적용할 것이 없으면 7번으로 간다.
4. DB 파일이 원래 있었다면 `backups/` 폴더를 만들고 사본을 만든다. 실패하면 중단한다.
5. `foreign_keys = OFF`로 바꾼다. 트랜잭션 안에서는 적용되지 않으므로 반드시 먼저 한다.
6. `BEGIN IMMEDIATE` 트랜잭션 하나에서 다음을 모두 처리한다. 하나라도 실패하면 전부 롤백한다.
   - 이력 테이블이 없으면 만든다.
   - `pending()`을 다시 호출한다. 이력 비교부터 전부 반복하므로, 그사이 다른 프로세스가 DB를 바꿨어도 잘못 적용하지 않는다.
   - SQL을 실행하고 이력을 기록한다.
   - `foreign_key_check` 결과가 비어 있지 않으면 예외를 던진다.
7. `foreign_keys = ON`으로 바꾸고 연결을 돌려준다.

`pending()`의 규칙은 다음과 같다.

- 이력 테이블이 없으면 적용된 이력을 빈 목록으로 본다. Phase 1에는 적용할 SQL이 없어 이력 테이블이 만들어지지 않으며, 이는 정상이다.
- 이력은 `ORDER BY id ASC`로 읽는다. 시각(`created_at`)으로 정렬하거나 비교하지 않는다.
- 이력의 해시 전체가 파일 목록의 앞부분과 순서까지 같아야 한다. 다르거나 이력이 더 많으면 예외를 던진다. 구버전 프로그램으로 새 DB를 열거나 배포된 SQL을 수정한 경우가 여기에 걸린다.
- 통과하면 `files.slice(history.length)`를 돌려준다.

예외가 나면 연결을 닫고 다시 던진다. 외래키 설정은 연결 단위이므로 닫힌 연결의 설정은 남지 않는다. 서버는 시작되지 않고 원인을 stderr에 출력한다.

### 사본

- 위치: `<데이터 경로>/backups/ops-desk-YYYYMMDD-HHmmss.db` (PC 시각)
- `VACUUM INTO`로 만든다. 동기로 동작하고 WAL에만 있는 최근 데이터도 포함한다.
- 최종 이름의 빈 파일을 배타적으로(`wx`) 만들어 이름을 먼저 차지한다. 같은 이름이 있으면 덮어쓰지 않고 실패로 처리한다. 동시에 실행된 프로세스끼리 임시 파일을 공유하지도 않는다.
- `.tmp` 이름으로 사본을 만들어 읽기 전용으로 열고 `quick_check`가 `ok`인지 확인하고, `fsync`로 디스크에 기록한 뒤 차지해 둔 이름으로 바꾼다. 도중에 실패하면 두 파일을 지운다. 강제 종료되면 0바이트 파일이 남을 수 있으며, 복원 절차에서 크기를 확인하는 이유다.
- 자동으로 삭제하지 않는다. 스키마가 바뀔 때만 생기므로 수가 적다.
- 복원 화면은 만들지 않고 README에 다음 수동 절차를 적는다. WAL에는 DB 본체에 없는 최근 데이터가 있을 수 있으므로 기존 파일을 삭제하지 않는다.
  1. Ops Desk를 완전히 종료하고 `node.exe` 프로세스가 남지 않았는지 확인한다.
  2. 복원할 사본이 있고 크기가 0이 아닌지 확인한다.
  3. `database/`에 있는 `ops-desk.db`, `ops-desk.db-wal`, `ops-desk.db-shm`을 모두 함께 새 폴더로 옮겨 보관한다.
  4. 사본을 `database/ops-desk.db`로 복사한다. 원본 사본은 `backups/`에 그대로 둔다.
  5. 사본을 만들 당시의 프로그램 버전 이상으로 실행해 데이터를 확인한다. 3번의 보관본은 확인이 끝날 때까지 지우지 않는다.
  6. 문제가 있어 원래대로 되돌릴 때는 다시 완전히 종료하고, 지금 `database/`에 있는 DB, WAL, SHM 파일을 모두 다른 새 폴더로 옮긴 다음, 3번의 보관본에 있던 파일만 전부 복사한다. 보관본에 WAL이나 SHM이 없었다면 `database/`에도 없어야 한다. 서로 다른 DB의 WAL이 섞이면 데이터가 손상될 수 있다.

### 확인된 핵심 코드

6번은 다음 구조를 따른다. 시제품에서 하위 데이터 보존, 위반 시 전체 롤백, 사본 실패 시 중단을 확인했다.

```ts
db.pragma('foreign_keys = OFF')
db.transaction(() => {
  db.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations
    (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)`)
  for (const m of pending()) {
    for (const statement of m.sql) db.exec(statement)
    insertHistory.run(m.hash, m.folderMillis)
  }
  const violations = db.pragma('foreign_key_check') as unknown[]
  if (violations.length) throw new Error('외래키 위반이 있어 DB 변경을 취소했습니다.')
}).immediate()
db.pragma('foreign_keys = ON')
```

`insertHistory`는 이력 테이블을 만든 뒤에 준비(prepare)해야 한다.

## 6. 요청 검사

`middleware/guard.ts`가 모든 API와 화면 요청에 적용한다.

| 조건 | 처리 |
|---|---|
| `Host`가 없거나 `127.0.0.1:<실행 포트>`, `localhost:<실행 포트>` 중 하나와 정확히 같지 않음 | 403 |
| `GET`, `HEAD`가 아니고 `Origin`이 `http://<Host 값>`과 다르거나 없음 | 403 |
| 그 외 | 통과 |

- 실행 포트는 배포본에서는 `NITRO_PORT`, 개발 서버에서는 `47833`이다.
- 원본 `Host` 헤더만 사용한다. `X-Forwarded-Host` 같은 전달 헤더는 믿지 않는다.
- `Origin`은 포트까지 같아야 하므로 다른 로컬 서버(`localhost:3000` 등)에서 보낸 변경 요청도 거부된다.
- 모든 응답에 `X-Frame-Options: DENY`를 넣어 다른 사이트가 화면을 끼워 넣지 못하게 한다.
- CORS 허용 헤더를 추가하지 않는다. `GET`과 `HEAD` 처리에서 데이터를 바꾸지 않는다.
- 빌드된 정적 파일(JS, CSS, 폰트)은 미들웨어보다 먼저 제공되어 검사를 거치지 않는다. 공개 소스와 같은 내용이므로 허용한다.

## 7. API와 오류 처리

### 상태 확인

`GET /api/health` → `{ "app": "ops-desk", "version": "0.1.0" }`

런처가 `OPSDESK_INSTANCE_ID`를 지정해 실행하면 같은 값을 `instance`로 함께 돌려준다. 없으면 항목을 넣지 않는다.

`useDb()`로 `SELECT 1`을 실행한 뒤 응답한다. 런처가 서버 준비 여부와 Ops Desk인지를 확인하는 데 사용한다. 버전은 `package.json`에서 읽어 `runtimeConfig.public.version`으로 전달하며 화면에도 같은 값을 표시한다.

### 오류 규칙

- 예상한 오류는 `createError({ statusCode, message })`로 던진다. `message`는 사용자가 읽을 한국어로 쓴다. HTTP 헤더에 들어가는 `statusMessage`에는 한글을 쓰지 않는다.
- 예상하지 못한 오류는 잡지 않는다. Nitro가 배포본에서 내부 내용을 숨기고 500으로 응답하며, 원인은 서버 로그에 남는다. 시제품에서 확인했다.
- `server/api/[...].ts`는 없는 API에 404를 반환한다. 이 파일이 없으면 화면 HTML이 200으로 반환된다.
- `error.vue`는 404와 그 외 오류를 한국어로 안내하고 대시보드로 돌아가는 버튼을 표시한다.
- 요청 본문은 `readInput(event, schema)`(`server/utils/read-input.ts`)로 읽는다. `zod` 규칙에 맞지 않으면 400과 첫 번째 오류의 문구로 응답한다. 규칙은 `shared/utils`에 두고 화면의 `UForm`과 함께 사용한다.
- 화면에서는 `errorMessage(error)`(`app/utils/error-message.ts`)로 문구를 정한다. 4xx는 서버의 문구를, 5xx와 연결 실패는 정해진 문구를 표시한다.

## 8. 화면

### 구성

- `ssr: false`로 한다. 로컬 단일 사용자 앱이라 서버 렌더링의 이점이 없다.
- `app.vue`: `UApp`에 한국어 locale(`@nuxt/ui/locale`의 `ko`)을 적용하고 문서 언어를 `ko`로 지정한다. 창 제목은 `Ops Desk`이며, 기본 포트(`47831`)가 아니면 `Ops Desk (<포트>)`로 표시한다. 런처가 창을 구분하는 데 사용한다.
- `layouts/default.vue`: `UDashboardGroup` 안에 접을 수 있는 `UDashboardSidebar`와 페이지 영역을 둔다.
  - 위쪽에 앱 이름, 가운데에 `UNavigationMenu`, 아래쪽에 버전을 표시한다.
  - `storage="local"`, `storage-key="ops-desk"`로 지정한다. 기본값인 쿠키는 같은 PC의 다른 로컬 서버와 공유된다.
- `pages/index.vue`: `UDashboardPanel`과 `UDashboardNavbar`에 제목, 사이드바 접기, 색상 모드 선택(`UColorModeSelect`)을 두고 본문에는 `UEmpty`만 표시한다.
- 메뉴에는 구현된 기능만 표시한다.

### 테마

| 항목 | 값 |
|---|---|
| 색상 | primary `emerald`, neutral `zinc` |
| 모드 | 시스템 / 라이트 / 다크, 기본은 시스템 |
| 폰트 | Noto Sans KR 400, 500, 600, 700 |
| 아이콘 | Lucide |

- 폰트는 `@nuxt/fonts`가 빌드할 때 내려받아 결과물에 넣는다. 시제품에서 124개 파일이 포함됐고 전체 정적 파일은 약 5.2MB다. 빌드하는 PC에는 인터넷이 필요하지만 실행할 때는 필요 없다.
- 아이콘은 `provider: 'server'`, `serverBundle: 'local'`, `fallbackToApi: false`를 모두 지정한다. `ssr: false`에서는 기본 `provider`가 외부 API를 쓰는 `iconify`가 되므로 `fallbackToApi`만으로는 부족하다.

### 이후 기능의 UI 기준

| 용도 | 사용 |
|---|---|
| 목록 | `UTable` |
| 등록과 수정 | 기본은 `USlideover`. 항목이 많거나 하위 목록이 길면 상세 페이지 |
| 삭제 확인 | `DeleteModal`(`app/components/DeleteModal.vue`). 대상 이름을 표시한다. |
| 결과 알림 | `useToast()` |
| 로딩과 빈 목록 | `UTable`의 `loading`, `UEmpty` |

자체 공통 컴포넌트는 같은 코드가 실제로 두 번 이상 필요해질 때 만든다.

## 9. 스크립트, 테스트, CI

| 명령 | 내용 |
|---|---|
| `pnpm dev` | `nuxt dev --host 127.0.0.1 --port 47833 --strictPort` |
| `pnpm build` | 배포본 빌드 |
| `pnpm start:local` | 배포본을 시험용 경로로 실행 |
| `pnpm typecheck` | `vue-tsc -b --noEmit` (실행 전에 `nuxt prepare`) |
| `pnpm test` | 단위 테스트 |
| `pnpm test:smoke` | 빌드된 배포본 확인 |
| `pnpm db:generate` | 마이그레이션 생성 |

테스트는 매번 운영체제 임시 폴더에 새 데이터 경로를 만들고 끝나면 지운다.

**단위 테스트**
- 데이터 폴더와 DB가 모두 없는 상태에서 빈 이력으로 열면 성공하고 사본이 생기지 않는다.
- 연 뒤의 실제 설정이 `journal_mode=wal`, `synchronous=2`(FULL), `foreign_keys=1`이다.
- 상위 테이블을 다시 만드는 마이그레이션 후 `ON DELETE CASCADE` 하위 데이터가 남아 있고 외래키가 켜져 있다.
- 사본이 한 번만 생기고, 사본에는 변경 전 구조와 WAL에만 있던 데이터까지 들어 있다.
- README의 복원 절차대로 사본을 되돌리면 정상으로 열린다. 그 뒤 6번 절차로 원래 상태로 돌아가면 복원 전 데이터가 그대로 있다.
- 외래키 위반이나 SQL 오류가 나면 구조, 데이터, 이력이 모두 이전 상태로 남는다.
- 사본을 만들 수 없으면 DB가 바뀌지 않는다.
- DB 이력이 파일보다 많거나 해시 또는 순서가 다르면 열지 않는다.
- 이력 파일이 없으면 열지 않는다.
- 6장 표의 각 조건과 4장 환경 변수의 정상·누락·잘못된 값.

**배포본 확인 (smoke)**
- `.output`을 임시 폴더로 복사해 실행하고 상태 확인 API가 200인지 확인한다.
- 다른 `Host`는 403, 다른 `Origin`의 `POST`는 403, 없는 API는 404다.
- 4장 표의 필수 변수가 없거나 지원하지 않는 변수가 있으면 종료 코드 1로 끝나고, 포트가 열리지 않으며 DB 파일도 생기지 않는다.
- 복사한 `.output/server/migrations`에 시험용 SQL을 추가해 실행하면 적용되고, 다시 실행해도 정상으로 시작한다.
- 런처 전용 변수에 따른 종료와 `instance` 응답은 [launcher.md](launcher.md) 8장을 따른다.

**개발 서버 확인**: `HOST`, `NUXT_HOST`, `NITRO_HOST`를 `0.0.0.0`으로, `PORT`, `NUXT_PORT`, `NITRO_PORT`를 다른 값으로 두고 `pnpm dev`를 실행해도 `127.0.0.1:47833`에서만 열리는지 5단계에서 한 번 직접 확인한다. CI에는 넣지 않는다.

**CI**: `main` push와 pull request에서 `windows-latest`로 설치, 타입 검사, 단위 테스트, 빌드, smoke 테스트, 패키징, 런처 테스트를 실행한다. Node.js는 26.15.1로 고정하고 권한은 `contents: read`만 준다. 릴리즈는 포함하지 않는다.

## 10. 구현 순서와 완료 기준

각 단계가 끝날 때마다 타입 검사와 해당 테스트를 통과해야 한다.

1. 프로젝트 구성: 패키지, 설정 파일, `.gitignore`, `.gitattributes`
2. 실행 환경 확인과 DB: `runtime-env.ts`, `migrate.ts`, `db.ts`, 플러그인, 단위 테스트
3. 요청 검사와 API: 미들웨어, 상태 확인, 404, 단위 테스트
4. 화면: 레이아웃, 테마, 대시보드, 오류 화면
5. 배포본: 마이그레이션 복사, `start-local.ts`, smoke 테스트
6. CI와 README(실행 방법, 데이터 위치, 복원 절차)

**완료 기준**
- [ ] 설치, 타입 검사, 단위 테스트, 빌드, smoke 테스트가 로컬과 CI에서 통과한다.
- [ ] 라이트와 다크 모드, 사이드바 접기, 새로고침 후 설정 유지가 동작한다.
- [ ] 화면을 여는 동안 외부 주소로 나가는 요청이 없다.
- [ ] 개발 서버와 테스트를 실행해도 `%LOCALAPPDATA%\OpsDesk`가 생기거나 바뀌지 않는다.
- [ ] 설계에 없는 패키지, 메뉴, 테이블이 없다.

## 11. Windows 배포 기반

런처의 상세 설계는 [launcher.md](launcher.md)에 있다. 서버가 런처에 보장하는 것은 다음과 같다.

- 4장의 필수 환경 변수 세 개로 실행한다. 작업 폴더에는 의존하지 않는다. 런처는 지원하지 않는 변수를 제거하고 실행한다.
- `GET /api/health`가 응답하고 `app`, `version`, `instance`가 모두 맞으면 준비가 끝난 것이다.
- `OPSDESK_EXIT_ON_STDIN_END=1`로 실행하면 stdin이 닫힐 때 요청을 마무리하고 DB를 닫은 뒤 종료 코드 0으로 끝난다.
- 환경 값이나 DB 문제로 시작하지 못하면 종료 코드 1로 끝나고 원인이 stderr에 남는다.
- 포트가 사용 중일 때는 종료 코드가 0일 수 있다. 시제품에서 확인했다. 런처는 종료 코드만으로 성공을 판단하지 않고 상태 확인 API를 기준으로 한다.
- DB는 포트를 열기 전에 열린다. 런처는 서버를 새로 실행하기 전에 데이터 경로를 기준으로 한 뮤텍스로 이미 실행 중인지 확인하고, 포트를 쓸 수 있는지도 확인한다.

## 12. Codex 검증 기록

2026-12-31 1차 검증(GPT-6.1 Sol, High)의 결론은 "수정 후 가능"이었고, 지적 7건을 모두 반영했다.

| 심각도 | 지적 | 반영 위치 |
|---|---|---|
| 차단 | 환경 변수 때문에 개발 서버가 외부에 열릴 수 있음 | 4장 개발 서버 (시제품에서 재현 후 확인) |
| 권장 | WAL의 `synchronous` 기본값에서 최근 저장이 유실될 수 있음 | 5장 연결 |
| 권장 | 첫 실행의 폴더와 이력 테이블 처리가 불명확 | 5장 실행 순서 |
| 권장 | 이력 정렬과 트랜잭션 안의 재검사 규칙이 불명확 | 5장 `pending()` |
| 권장 | `Host`의 포트를 검사하지 않아 확정된 기획과 다름 | 6장 |
| 권장 | 소켓과 TLS 환경 변수를 처리하지 않음 | 4장 |
| 권장 | 복원 실패 시 기존 데이터를 잃을 수 있음 | 5장 사본 |

같은 날 재검증에서 6건은 해소, 복원 지적은 일부 해소로 판정됐고 새 지적은 없었다. 남은 부분(복원 후 원래대로 되돌리는 절차)은 5장 사본의 6번과 9장 테스트에 반영했다. 이 문구 보완은 다시 검증하지 않았다.

### 구현 검증

2026-12-31 1차 구현 검증에서 지적 4건이 나왔고 모두 수정했다. 재검증에서 4건 모두 해소, 새 지적 없음, "완료 가능"으로 판정됐다. Codex는 읽기 전용이라 DB 테스트와 smoke 테스트를 직접 실행하지 못했고, 이 결과는 Claude가 로컬에서 확인했다.

| 심각도 | 지적 | 수정 |
|---|---|---|
| 차단 | 동시 실행 시 변경 전 사본을 덮어쓸 수 있음 | 사본 이름을 배타적으로 먼저 차지 |
| 권장 | 드라이브 없는 데이터 경로 허용 | 거부 |
| 권장 | smoke 테스트가 상태 확인 오류를 놓칠 수 있음 | 응답 상태와 내용 검사 |
| 권장 | 복원 테스트가 WAL 누락을 놓칠 수 있음 | WAL에만 있는 데이터로 검사 |
