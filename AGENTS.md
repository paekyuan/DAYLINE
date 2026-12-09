# DAYLINE 공동 개발

- 작업을 시작하기 전에 최신 `main`을 가져오고 이슈나 작업 요청을 확인한다. GPT와 Gemini는 작업마다 서로 다른 브랜치를 사용하고, 같은 변경을 동시에 수정하게 되면 PR에서 먼저 조율한다.
- 변경은 PR로 제출한다. PR에 변경 목적, 영향 범위, 테스트 결과, 알려진 제약을 적는다. 검토를 거쳐 `main`에 병합한다.
- `worker/index.ts`는 호스팅 진입점, `ui/`는 화면, `lib/`는 도메인과 API 및 저장 로직, `drizzle/`은 마이그레이션, `portable/`은 설치형 환경이다. 기존 로직과 스타일을 우선 재사용한다.
- 상담 원문, 기존 API 호환성, 계정별 데이터 격리, 게스트 AI 로그인 제한과 요금제 권한을 보존한다. 실제 고객 데이터·DB 사본·토큰·비밀값을 커밋하거나 AI 프롬프트에 넣지 않는다.
- 검증은 `node --test tests/*.test.mjs portable/*.test.mjs`, `npm run typecheck`, `npm run build`로 한다. 검증하지 못한 사항은 PR에 명시한다.
- GitHub 병합과 ChatGPT Sites 운영 배포는 별도로 진행한다. 운영 배포나 DB 마이그레이션은 해당 작업에 명시된 범위에서만 수행한다.

- 화면 및 스타일 변경은 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)를 준수한다. 공통 토큰과 컴포넌트를 우선 재사용한다.
