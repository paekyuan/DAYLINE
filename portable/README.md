# DAYLINE 설치형

관리자 한 명이 사용하는 독립 실행형 배포입니다. Node.js 24 LTS와 SQLite로 실행하며 웹 화면, 데이터 규칙, AI 서비스는 호스팅 버전과 같은 소스를 사용합니다. 이 설치의 데이터와 로그인은 호스팅 버전과 별개입니다. 모든 명령은 프로젝트 루트에서 실행합니다.

## 내 컴퓨터에서 시작

```sh
node portable/setup.mjs owner@example.com
node --env-file=portable/runtime.env portable/server.mjs
```

첫 명령에 운영자 이메일을 입력하세요. 화면에 한 번만 나오는 관리자 비밀번호를 비밀번호 관리자에 보관하세요. 브라우저에서 http://127.0.0.1:8787 에 접속합니다. 설정 파일 예시는 `portable/config.example`에 있습니다. 기존 설정을 유지한 채 재실행할 때는 두 번째 명령만 사용하세요.

## 도메인과 HTTPS로 운영

1. 서버에 Docker Engine과 Compose를 설치하고 사용할 도메인의 DNS를 서버에 연결합니다. 표준 HTTP 및 HTTPS 포트를 Caddy에 연결합니다.
2. 처음 설치할 때 아래 명령으로 도메인·키·관리자 설정을 만듭니다. 이미 설치했다면 기존 `runtime.env`에서 `PUBLIC_ORIGIN`만 변경합니다. 도메인에는 마지막 슬래시를 붙이지 않습니다.
3. 컨테이너를 실행합니다. Caddy가 TLS를 종료하고, 앱 컨테이너는 내부 네트워크에서만 요청을 받습니다.

```sh
node portable/setup.mjs owner@example.com https://dayline.example.com
docker compose --env-file portable/runtime.env -f portable/compose.yaml up -d --build
```

기존 서버에 HTTPS 프록시가 있다면 Node 실행 방식도 사용할 수 있습니다. 원본 `Host`를 유지해 로컬 Node 포트로 프록시하고 `PUBLIC_ORIGIN`을 외부 HTTPS 주소로 설정하세요.

## AI와 일정

생성형 AI를 쓰려면 `portable/runtime.env`의 `OPENAI_API_KEY`를 설정하고 서버를 재시작하세요. 화면의 AI 이용 동의와 생성 시 확인이 필요합니다. 키가 없으면 로컬 문구를 사용합니다. 외부 AI 사용 비용은 해당 키 소유자의 계정에 청구됩니다.

서버 프로세스가 시작될 때와 이후 매분 예약 대상을 검사합니다. 브라우저를 닫아도 서버가 켜져 있으면 설정 시각에 생성됩니다. 예정 시각에 호스트가 꺼져 있었다면 재시작 후 그날의 누락분을 처리합니다. 서버의 시간 동기화를 유지하세요.

## 데이터 보관과 복구

로컬은 `portable/data/dayline.sqlite`, Compose는 `dayline-data` 볼륨에 기록합니다. 암호화 키를 잃으면 저장한 고객 기록을 읽을 수 없으므로 `runtime.env`와 암호화된 데이터 백업을 접근이 분리된 안전한 장소에 보관하세요. 백업은 앱을 정지한 뒤 SQLite 파일과 같은 디렉터리의 WAL/SHM 파일이 있으면 함께 복사합니다. 복원은 앱을 정지하고 데이터 디렉터리와 같은 암호화 키를 복원한 뒤 서버를 시작합니다. 관리자 비밀번호 해시를 교체한 뒤 서버를 재시작하면 기존 세션이 만료됩니다. `docker compose down -v`는 데이터 볼륨까지 삭제합니다.

마이그레이션은 서버 시작 시 파일 순서대로 트랜잭션에서 한 번씩 실행됩니다. 적용 후 파일을 수정하면 시작을 중단합니다. 버전 업데이트 전 복구 가능한 백업을 확보하세요.

## 테스트

```sh
node --test portable/*.test.mjs
```
