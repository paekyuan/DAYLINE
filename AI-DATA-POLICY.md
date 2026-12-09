# DAYLINE 외부 AI 데이터 처리 정책

운영 배포의 서버 바인딩 `DAYLINE_AI_DATA_POLICY`에 승인 목록을 JSON 배열로 등록합니다. 기본값은 빈 목록입니다. 브라우저 요청, 기존 `ai_consent`, 상담 분석 버튼으로 원문 승인을 만들 수 없습니다. 기존 계정·고객의 처리 거부 기록은 우선합니다.

| 설정 | 입력 |
| --- | --- |
| owner, customer | 내부 업무 공간 ID와 고객 ID. 신규 등록 신청서는 고객 값 `prospective`와 검토한 본문 해시를 사용 |
| recipient | `cloudflare-workers-ai` |
| purposes | `chat`, `consultation`, `radar`, `memory`, `intake`, `draft` 중 승인 범위. RADAR에서 원문을 쓰려면 `radar`와 `memory` 모두 승인 |
| fields | `name`, `age`, `consultation`, `insurance`, `requests`, `promises`, `notes`, `health`, `question` 중 승인 범위 |
| basis, transferBasis | 개인정보 처리 근거 및 외부 처리·이전에 적용되는 내부 검토 기록의 식별자 |
| sensitiveBasis | 건강·질병 정보를 처리할 때 적용하는 별도 동의 또는 법령 근거의 기록 식별자 |
| expiresAt | 승인 만료 시각. 시간대를 포함한 ISO 8601 문자열 |
| reviewedText | `{sha256, field, sensitivity}` 객체 배열. 서식과 공백을 포함한 정확한 UTF-8 원문의 SHA-256과 검토된 분류 `ordinary` 또는 `health` |

검토 시 해당 데이터와 처리 목적, 수신자, 국외 이전 해당 여부와 근거, 만료·철회 절차를 기록합니다. 민감정보 검토에는 별도의 근거를 연결합니다. 승인 목록에는 문장 원문과 동의서 사본을 넣지 않습니다. 전화번호, 주민등록번호, 계정 비밀번호, API 키를 포함한 기록은 승인 대상에서 제외합니다. 코드의 식별자 검사는 추가 방어이며 원문 검토를 대신하지 않습니다.

원문이 수정되면 해시가 달라져 재검토가 필요합니다. 보험 가입 필드는 정책에서 지정한 순서로 구성한 JSON 문자열을 검토합니다. 상담 분석 결과와 채팅 원문 질문을 다시 사용할 때도 해당 문자열을 별도로 검토합니다. 이전 RADAR 분석이 승인된 원문을 사용했다면 파생 텍스트는 이후 요청에 재전송하지 않습니다.

기존 제한 데이터 경로에는 현재의 좁은 동의와 최소화 규칙을 적용합니다. 가상 검증 URL은 기존 회귀 테스트에 사용합니다. 운영 상담 분석은 서버의 원문 승인 정책을 사용합니다.
