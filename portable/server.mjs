import {accountThemeApi,accountThemeAttribute} from '../lib/account-theme.js';
import {portableWorkRoutes} from '../lib/work-routes.js';
import {officialInbox} from '../lib/official-notices.js';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from './db.mjs';
import { makeAuth } from './auth.mjs';

const defaultUi = fileURLToPath(new URL('../ui/', import.meta.url));
const mime = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.ico':'image/x-icon', '.woff2':'font/woff2' };
const localHosts = new Set(['localhost','127.0.0.1','[::1]']);
const bodyLimit = 4 * 1024 * 1024;
function page(form, heading, message = '', theme = '') {
  return '<!doctype html><html lang="ko"' + theme + '><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#FFFFFF"><title>DAYLINE · ' + heading + '</title><script src="/theme-bootstrap.js"></script><link rel="stylesheet" href="/theme.css"><style>*{box-sizing:border-box}body{background:var(--dlt-portable-canvas);color:var(--dlt-portable-ink);margin:0;min-height:100svh;display:grid;place-items:center;font:16px system-ui,sans-serif}main{width:min(92vw,420px);background:var(--dlt-surface);border:1px solid var(--dlt-portable-border);border-radius:20px;padding:38px;box-shadow:0 10px 55px var(--dlt-portable-shadow)}small{font-size:15px;font-weight:800;letter-spacing:.14em;color:var(--dlt-portable-wordmark)}h1{font-size:27px;margin:30px 0 24px}label{display:block;font-weight:650;font-size:15px;margin-top:16px}input,button{font:inherit;border-radius:9px;width:100%;padding:12px;margin-top:6px}input{border:1px solid var(--dlt-portable-input-border)}button{background:var(--dlt-portable-accent);color:var(--dlt-primary-foreground);border:none;margin-top:24px;cursor:pointer}p{line-height:1.55;color:var(--dlt-portable-error)}a{color:var(--dlt-portable-accent)}</style></head><body><main><small>DAYLINE</small><h1>' + heading + '</h1>' + (message ? '<p role="alert">' + message + '</p>' : '') + form + '</main></body></html>';
}
const loginForm = '<form method="post" action="/login"><label>이메일<input type="email" name="email" maxlength="254" autocomplete="username" required autofocus></label><label>비밀번호<input type="password" name="password" maxlength="512" autocomplete="current-password" required></label><button>로그인</button></form>';
const logoutForm = '<form method="post" action="/logout"><button>로그아웃</button></form><p><a href="/">업무로 돌아가기</a></p>';

function loadUi(directory) {
  const result = new Map();
  function walk(relative = '') {
    for (const entry of readdirSync(join(directory, relative), { withFileTypes:true })) {
      const path = join(relative,entry.name);
      if (entry.isDirectory()) walk(path);
      if (entry.isFile() && mime[extname(path)]) {
        const type = mime[extname(path)];
        result.set('/' + path.replaceAll('\\','/'), { data:readFileSync(join(directory,path)), type: type.startsWith('text/') ? type + '; charset=utf-8' : type });
      }
    }
  }
  walk();
  const index = result.get('/index.html');
  if (!index) throw new Error('ui/index.html 파일이 필요합니다.');
  result.set('/',index);
  return result;
}

async function readBody(req, max) {
  if (Number(req.headers['content-length'] ?? 0) > max) throw Object.assign(new Error('요청 내용이 너무 큽니다.'), {status:413});
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error('요청 내용이 너무 큽니다.'), {status:413});
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

export function makeServer({ origin, email, hash, env, api, uiDirectory = defaultUi }) {
  const site = new URL(origin);
  if (site.origin !== origin || (site.protocol !== 'https:' && !(site.protocol === 'http:' && localHosts.has(site.hostname)))) {
    throw new Error('PUBLIC_ORIGIN에 HTTPS 주소 또는 로컬 주소를 설정하세요. 마지막 슬래시는 제외합니다.');
  }
  const secure = site.protocol === 'https:';
  const auth = makeAuth(email, hash, secure);
  const assets = loadUi(uiDirectory);
  return createServer({requestTimeout:30_000, headersTimeout:15_000, maxHeaderSize:16_384}, async (req, res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
    if (secure) res.setHeader('Strict-Transport-Security','max-age=31536000');
    function end(status, payload = '', type = 'text/plain; charset=utf-8') {
      res.statusCode = status;
      res.setHeader('Content-Type',type);
      res.end(req.method === 'HEAD' ? undefined : payload);
    }
    function redirect(destination) { res.setHeader('Location',destination); end(303); }
    const html = 'text/html; charset=utf-8';
    try {
      if (req.headers.host !== site.host) return end(400,'주소를 확인하세요.');
      const url = new URL(req.url, site);
      if (url.origin !== origin) return end(400,'주소를 확인하세요.');
      const method = req.method;
      if (!['GET','POST','HEAD'].includes(method)) return end(405);
      if (method === 'POST' && req.headers.origin !== origin) return end(403,'요청한 페이지의 주소를 확인하세요.');
      const signedIn = auth.authenticated(req.headers.cookie);
      if (url.pathname === '/login' || url.pathname === '/signin-with-chatgpt') {
        if (signedIn) return redirect('/');
        if (method !== 'POST') return end(200,page(loginForm,'업무 공간 로그인'),html);
        if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return end(415);
        const params = new URLSearchParams((await readBody(req,4096)).toString());
        const result = await auth.login(req.socket.remoteAddress ?? 'local',params.get('email') ?? '',params.get('password') ?? '');
        if (result.cookie) { res.setHeader('Set-Cookie',result.cookie); return redirect('/'); }
        if (result.status === 429) res.setHeader('Retry-After','600');
        return end(result.status,page(loginForm,'업무 공간 로그인',result.status === 429 ? '로그인 시도가 많습니다. 10분 후 다시 시도하세요.' : '이메일과 비밀번호를 확인하세요.'),html);
      }
      if (['/theme.css','/theme-bootstrap.js'].includes(url.pathname) && method!=='POST') {
        const asset = assets.get(url.pathname);
        return asset ? end(200, asset.data, asset.type) : end(404);
      }
      if (!signedIn) {
        if (url.pathname.startsWith('/api/')) return end(401,JSON.stringify({error:'로그인이 필요합니다.'}),'application/json; charset=utf-8');
        return redirect('/login');
      }
      if (url.pathname === '/logout' || url.pathname === '/signout-with-chatgpt') {
        if (method === 'POST') { res.setHeader('Set-Cookie',auth.logout(req.headers.cookie)); return redirect('/login'); }
        return end(200,page(logoutForm,'로그아웃할까요?','',await accountThemeAttribute(env.DB,'portable-owner')),html);
      }
      // The scheduler is private process code. Do not forward operator or service endpoints.
      if (url.pathname === '/api/session' && method === 'GET') {
        return end(200,JSON.stringify({id:'portable-owner',email}),'application/json; charset=utf-8');
      }
      if (url.pathname === '/api/account/theme') {
        const headers = new Headers();
        for (const key of ['origin','content-type','x-dayline-account']) {
          if (req.headers[key]) headers.set(key,req.headers[key]);
        }
        const body = method==='POST' ? await readBody(req,256) : undefined;
        const response = await accountThemeApi(new Request(url,{method,headers,body}),env,'portable-owner');
        return end(response.status,Buffer.from(await response.arrayBuffer()),'application/json; charset=utf-8');
      }
      if (url.pathname === '/api/notifications' && method !== 'HEAD') {
        const headers = new Headers();
        for (const key of ['x-dayline-account','x-dayline-notice-read']) {
          if (req.headers[key]) headers.set(key, req.headers[key]);
        }
        const response = await officialInbox(new Request(url,{method,headers}),env,'portable-owner');
        return end(response.status,Buffer.from(await response.arrayBuffer()),'application/json; charset=utf-8');
      }
      if (portableWorkRoutes.has(url.pathname)) {
        const headers = new Headers({'oai-authenticated-user-id':'portable-owner','oai-authenticated-user-email':email});
        if (req.headers.origin) headers.set('Origin', origin);
        if (req.headers['content-type']) headers.set('Content-Type',req.headers['content-type']);
        const request = new Request(url, {method, headers, body:method === 'POST' ? await readBody(req,bodyLimit) : undefined});
        const response = await api(request,env);
        res.statusCode = response.status;
        response.headers.forEach((value,key) => res.setHeader(key,value));
        res.end(method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
        return;
      }
      if (method === 'POST') return end(405);
      const asset = assets.get(url.pathname);
      if (!asset) return end(404,'페이지를 찾을 수 없습니다.');
      if (url.pathname==='/' || url.pathname==='/index.html') {
        const theme = await accountThemeAttribute(env.DB,'portable-owner');
        return end(200,asset.data.toString().replace('<html lang="ko"','<html lang="ko"'+theme),asset.type);
      }
      end(200, asset.data, asset.type);
    } catch (err) {
      end(err?.status ?? 500, err?.status === 413 ? err.message : '요청을 처리할 수 없습니다.');
    }
  });
}

async function start() {
  const {handleApi} = await import('../lib/api.js');
  const { PUBLIC_ORIGIN, DAYLINE_OWNER_EMAIL, DAYLINE_OWNER_HASH, DAYLINE_DATA_KEY, DAYLINE_DB_PATH, OPENAI_API_KEY, OPENAI_MODEL } = process.env;
  if (!/^[a-f\d]{64}$/i.test(DAYLINE_DATA_KEY ?? '')) throw new Error('DAYLINE_DATA_KEY 설정을 확인하세요.');
  const path = resolve(DAYLINE_DB_PATH || 'portable/data/dayline.sqlite');
  process.umask(0o077);
  mkdirSync(dirname(path), { recursive:true, mode:0o700 });
  const db = openDatabase(path);
  const env = { DB:db, DAYLINE_DATA_KEY, OPENAI_API_KEY, OPENAI_MODEL, CLOUDFLARE_ACCOUNT_ID:process.env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN:process.env.CLOUDFLARE_AI_TOKEN, CLOUDFLARE_AI_MODEL:process.env.CLOUDFLARE_AI_MODEL };
  try {
    const server = makeServer({origin:PUBLIC_ORIGIN, email:DAYLINE_OWNER_EMAIL, hash:DAYLINE_OWNER_HASH, env, api:handleApi});
    server.on('error', () => { console.error('서버를 시작할 수 없습니다. 포트와 권한을 확인하세요.'); process.exit(1); });
    server.listen(Number(process.env.PORT || 8787), process.env.DAYLINE_BIND || '127.0.0.1', () => {
      console.log('DAYLINE 서버를 시작했습니다.');
      const shutdown = () => server.close(() => { db.close(); process.exit(0); });
      process.once('SIGTERM',shutdown);
      process.once('SIGINT',shutdown);
    });
  } catch (err) { db.close(); throw err; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  start().catch(() => { console.error('DAYLINE 실행 실패. 환경 설정, 데이터 경로, 마이그레이션을 확인하세요.'); process.exitCode = 1; });
}
