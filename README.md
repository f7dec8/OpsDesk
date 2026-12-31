# Ops Desk

A lightweight, local-first IT operations management tool.

IT 시스템 운영 및 유지보수 업무를 위한 개인용 로컬 업무 관리 프로그램입니다. 실제 업무에 필요한 기능을 하나씩 추가하고 있으며, 현재는 인력 관리, 업체 관리, 시스템 관리를 사용할 수 있습니다. 지속적인 유지보수와 기술지원은 보장하지 않습니다.

## 실행

Windows 10과 11(64비트)에서 실행합니다. Node.js를 설치할 필요가 없습니다.

1. [Releases](https://github.com/f7dec8/OpsDesk/releases)에서 `ops-desk-v<버전>-win-x64.zip`을 내려받아 압축을 모두 풉니다.
2. `OpsDesk` 폴더의 `OpsDesk.exe`를 실행합니다. Edge 또는 Chrome 창으로 화면이 열립니다.
3. 창을 닫아도 프로그램은 계속 실행됩니다. 트레이 아이콘을 누르면 화면이 다시 열리고, 아이콘을 오른쪽 클릭해 종료합니다.

코드 서명이 없어 처음 실행할 때 "Windows의 PC 보호" 경고가 나올 수 있습니다. 이 저장소에서 받은 파일이 맞으면 "추가 정보"를 누른 뒤 "실행"을 누릅니다.

### 업데이트

1. 트레이 아이콘에서 Ops Desk를 종료합니다.
2. 기존 `OpsDesk` 폴더를 지우고 새 버전의 폴더로 바꿉니다. 덮어쓰면 이전 버전의 파일이 남습니다.

업무 데이터는 다른 폴더에 있으므로 영향을 받지 않습니다.

### 시험용으로 실행

다른 데이터 폴더와 포트를 함께 지정하면 실제 업무 데이터를 건드리지 않고 실행할 수 있습니다. 릴리즈를 게시하기 전 확인에도 이 방법을 사용합니다.

```powershell
.\OpsDesk.exe --data-dir C:\temp\ops-desk-test --port 47840
```

## 개발

Node.js 26.15.1 이상(27 미만)과 pnpm이 필요합니다.

```powershell
pnpm install
pnpm dev
```

http://127.0.0.1:47833 에서 열립니다. 개발 서버는 항상 저장소의 `.data/`만 사용합니다.

| 명령 | 내용 |
|---|---|
| `pnpm typecheck` | 타입 검사 |
| `pnpm test` | 단위 테스트 |
| `pnpm build` | 배포본 빌드 (폰트를 내려받으므로 인터넷 필요) |
| `pnpm test:smoke` | 빌드한 배포본 확인 |
| `pnpm start:local` | 빌드한 배포본을 `.data-preview/`와 포트 47832로 실행 |
| `pnpm package` | 런처를 빌드하고 `dist/`에 배포 ZIP 생성 (`pnpm build` 필요, 처음에는 Node.js를 내려받음) |
| `pnpm test:launcher` | 배포 ZIP을 임시 폴더에 풀어 런처 확인 |
| `pnpm db:generate --name <설명>` | `server/database/schema.ts` 변경으로 마이그레이션 생성 |

마이그레이션은 앱이 시작할 때 적용됩니다. `drizzle-kit migrate`와 `drizzle-kit push`는 사용하지 않습니다.

## 서버 직접 실행

보통은 `OpsDesk.exe`가 처리합니다. `.output/server/index.mjs`는 다음 환경 변수가 모두 있어야 시작합니다.

| 변수 | 값 |
|---|---|
| `OPSDESK_DATA_DIR` | 데이터 폴더의 절대 경로 |
| `NITRO_HOST` | `127.0.0.1` |
| `NITRO_PORT` | 1024~65535 (기본 사용 포트는 47831) |

## 데이터

    <데이터 폴더>/
    ├── database/ops-desk.db
    ├── backups/ops-desk-YYYYMMDD-HHmmss.db
    └── logs/server.log, server.previous.log

실제 업무 데이터 폴더는 `%LOCALAPPDATA%\OpsDesk`입니다. 이름과 연락처를 포함한 모든 내용이 암호화되지 않은 DB와 그 사본에 저장됩니다. 비밀번호를 저장하지 말고, PC 디스크가 암호화(BitLocker 등)되어 있는지와 회사의 개인정보 정책을 확인한 뒤 사용하세요.

DB 구조가 바뀌는 업데이트를 처음 실행할 때 변경 직전의 사본이 `backups/`에 만들어집니다. 정기 백업은 하지 않으며 사본을 자동으로 삭제하지도 않습니다.

### 사본으로 복원

`ops-desk.db-wal`에는 아직 `ops-desk.db`에 합쳐지지 않은 최근 데이터가 있을 수 있습니다. 기존 파일을 삭제하지 말고 항상 함께 옮기세요.

1. Ops Desk를 완전히 종료하고, 작업 관리자에서 Ops Desk가 실행한 `node.exe`가 남아 있지 않은지 확인합니다.
2. `backups/`에 복원할 사본이 있고 크기가 0이 아닌지 확인합니다.
3. `database/`의 `ops-desk.db`, `ops-desk.db-wal`, `ops-desk.db-shm`을 있는 대로 모두 새 폴더로 옮겨 보관합니다.
4. 사본을 `database/ops-desk.db`로 복사합니다. `backups/`의 원본은 그대로 둡니다.
5. 사본을 만들 당시의 프로그램 버전 이상으로 실행해 데이터를 확인합니다. 확인이 끝날 때까지 3번의 보관본을 지우지 않습니다.
6. 원래대로 되돌리려면 다시 완전히 종료하고, 지금 `database/`에 있는 세 종류의 파일을 모두 다른 새 폴더로 옮긴 뒤 3번의 보관본에 있던 파일만 전부 복사합니다. 보관본에 `-wal`이나 `-shm`이 없었다면 `database/`에도 없어야 합니다.

## 문서

- [기획 검토와 확정 사항](docs/00-project/review.md)
- [공통 영역 설계](docs/01-common/design.md)
- [런처와 배포 설계](docs/01-common/launcher.md)
- [인력 관리 설계](docs/02-members/design.md)
- [업체 관리 설계](docs/03-vendors/design.md)
- [시스템 관리 설계](docs/04-systems/design.md)

## 라이선스

[MIT](LICENSE)
