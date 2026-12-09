import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(derive);
const parameters = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const digest = value => createHash('sha256').update(value).digest();
const sessionLife = 8 * 60 * 60 * 1000;
const loginWindow = 10 * 60 * 1000;

export async function passwordHash(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, parameters);
  return salt.toString('hex') + ':' + key.toString('hex');
}

export function makeAuth(email, encodedHash, secure = true, clock = Date.now) {
  if (!email || !/^[a-f\d]{32}:[a-f\d]{64}$/i.test(encodedHash ?? '')) throw new Error('관리자 이메일 또는 비밀번호 해시 설정을 확인하세요.');
  const [salt, expected] = encodedHash.split(':').map(x => Buffer.from(x, 'hex'));
  const username = digest(email.trim().toLowerCase());
  const sessions = new Map();
  const attempts = new Map();
  const name = secure ? '__Host-dayline' : 'dayline_local';
  const options = '; Path=/; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '');
  let active = 0;
  function token(cookie) {
    return String(cookie ?? '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1);
  }
  function reap() {
    const now = clock();
    for (const [id, expiry] of sessions) if (expiry <= now) sessions.delete(id);
    for (const [ip, record] of attempts) if (record.until <= now) attempts.delete(ip);
  }
  return {
    async login(address, submittedEmail, password) {
      reap();
      if (active >= 2 || (!attempts.has(address) && attempts.size >= 1024)) return { status: 429 };
      const attempt = attempts.get(address) ?? { count: 0, until: clock() + loginWindow };
      if (attempt.count >= 8) return { status: 429 };
      attempt.count++;
      attempts.set(address, attempt);
      active++;
      try {
        const candidate = await scrypt(password, salt, 32, parameters);
        const matchEmail = timingSafeEqual(digest(submittedEmail.trim().toLowerCase()), username);
        if (!timingSafeEqual(candidate, expected) || !matchEmail) return { status: 401 };
        attempts.delete(address);
        const id = randomBytes(32).toString('hex');
        if (sessions.size >= 32) sessions.delete(sessions.keys().next().value);
        sessions.set(digest(id).toString('hex'), clock() + sessionLife);
        return { status: 303, cookie: name + '=' + id + options + '; Max-Age=' + sessionLife / 1000 };
      } finally { active--; }
    },
    authenticated(cookie) {
      const id = token(cookie);
      return !!id && (sessions.get(digest(id).toString('hex')) ?? 0) > clock();
    },
    logout(cookie) {
      const id = token(cookie);
      if (id) sessions.delete(digest(id).toString('hex'));
      return name + '=' + options + '; Max-Age=0';
    }
  };
}
