import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { passwordHash } from './auth.mjs';

const email = process.argv[2];
const origin = process.argv[3] || 'http://127.0.0.1:8787';
if (!/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email ?? '') || !URL.canParse(origin) || new URL(origin).origin !== origin || !(/^https:\/\//.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin))) {
  console.error('사용법: node portable/setup.mjs owner@example.com https://dayline.example.com');
  process.exit(1);
}
const password = randomBytes(18).toString('base64url');
const filename = new URL('./runtime.env',import.meta.url);
try {
  writeFileSync(filename,[
    'PUBLIC_ORIGIN=' + origin,
    'DAYLINE_OWNER_EMAIL=' + email,
    'DAYLINE_OWNER_HASH=' + await passwordHash(password),
    'DAYLINE_DATA_KEY=' + randomBytes(32).toString('hex'),
    'OPENAI_API_KEY=',
    'OPENAI_MODEL=gpt-4.1-mini',
    ''
  ].join('\n'), {mode:0o600,flag:'wx'});
  console.log('관리자 비밀번호 (한 번만 표시): ' + password);
} catch (err) {
  console.error(err.code === 'EEXIST' ? '기존 runtime.env가 있습니다. 기존 설정을 보존했습니다.' : '설정 파일을 만들 수 없습니다.');
  process.exitCode = 1;
}
