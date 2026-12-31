# Ops Desk

A lightweight, local-first IT operations management tool.

IT 시스템 운영 및 유지보수 업무를 위한 개인용 로컬 업무 관리 프로그램입니다. 실제 업무에 필요한 기능을 하나씩 추가하고 있으며, 현재는 공통 기반만 있습니다. 지속적인 유지보수와 기술지원은 보장하지 않습니다.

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
| `pnpm db:generate --name <설명>` | `server/database/schema.ts` 변경으로 마이그레이션 생성 |

마이그레이션은 앱이 시작할 때 적용됩니다. `drizzle-kit migrate`와 `drizzle-kit push`는 사용하지 않습니다.

## 배포본 실행

`.output/server/index.mjs`는 다음 환경 변수가 모두 있어야 시작합니다.

| 변수 | 값 |
|---|---|
| `OPSDESK_DATA_DIR` | 데이터 폴더의 절대 경로 |
| `NITRO_HOST` | `127.0.0.1` |
| `NITRO_PORT` | 1024~65535 (기본 사용 포트는 47831) |

## 데이터

    <데이터 폴더>/
    ├── database/ops-desk.db
    └── backups/ops-desk-YYYYMMDD-HHmmss.db

실제 업무 데이터 폴더는 `%LOCALAPPDATA%\OpsDesk`입니다. DB는 암호화되지 않으므로 비밀번호를 저장하지 마세요.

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

## 라이선스

[MIT](LICENSE)
