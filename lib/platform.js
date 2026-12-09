import {privateJson as json,readUtf8Body} from './http.js';
import {serviceRoute} from '../ui/platform-services.js';

const sessions = new WeakMap();
const workTables = [
  'console_accounts','desks','records','account_profiles','widget_resources',
  'chat_sessions','ai_usage_days','radar_activation',
];
export const error = (message, status=400) => Object.assign(new Error(message), {status});

export function platformStorage(db) {
  if (!sessions.has(db)) {
    const setup = db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS dayline_service_accounts (owner TEXT PRIMARY KEY NOT NULL, last_service TEXT NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS dayline_service_routes (owner TEXT NOT NULL, service TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(owner,service))"),
      db.prepare("CREATE TABLE IF NOT EXISTS dayline_study_settings (owner TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL)"),
    ]).catch(cause => { sessions.delete(db); throw cause; });
    sessions.set(db, setup);
  }
  return sessions.get(db);
}

export async function platformSession(db, owner) {
  await platformStorage(db);
  const [account, routes] = await db.batch([
    db.prepare('SELECT last_service FROM dayline_service_accounts WHERE owner=?').bind(owner),
    db.prepare('SELECT service,path FROM dayline_service_routes WHERE owner=?').bind(owner),
  ]);
  let lastService = account.results[0]?.last_service ?? null;
  if (!lastService) {
    const tables = await db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
    const known = new Set(tables.results.map(row => row.name));
    const queries = workTables.filter(name => known.has(name)).map(name =>
      db.prepare(`SELECT 1 FROM ${name} WHERE owner=? LIMIT 1`).bind(owner));
    if (queries.length && (await db.batch(queries)).some(result => result.results.length)) lastService = 'work';
  }
  const paths = {work:'/work', study:'/study'};
  for (const {service,path} of routes.results) {
    if (serviceRoute(service,path)) paths[service] = path;
  }
  return {lastService, paths};
}

async function requestBody(request,maxBytes) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    throw error('요청 출처가 일치하지 않아요.',403);
  }
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw error('JSON 형식으로 요청해 주세요.',415);
  }
  try {
    const text = await readUtf8Body(request,maxBytes,{
      missing:()=>error('요청 본문이 필요해요.'),
      oversized:()=>error('요청이 너무 커요.',413),
    });
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw error('요청 형식을 확인해 주세요.');
    return value;
  } catch (cause) {
    if (cause.status) throw cause;
    throw error('요청 형식을 확인해 주세요.');
  }
}

export async function platformApi(request, env, owner, service, handler, {maxBytes=8192}={}) {
  if (!owner) return json({error:'로그인이 필요해요.'},401);
  if (service && request.headers.get('x-dayline-service') !== service) return json({error:'서비스 접근 범위를 확인해 주세요.'},403);
  const pinned = request.headers.get('x-dayline-account');
  if ((service || request.method !== 'GET' || pinned !== null) && pinned !== owner) {
    return json({error:'계정이 변경됐어요. 다시 접속해 주세요.'},409);
  }
  if (!['GET','POST'].includes(request.method)) return json({error:'지원하지 않는 요청이에요.'},405);
  try {
    const body = request.method === 'POST' ? await requestBody(request,maxBytes) : null;
    if (!env.DB) throw error('저장소에 연결할 수 없어요.',503);
    await platformStorage(env.DB);
    return json(await handler(body));
  } catch (cause) {
    if (!cause.status) console.error('DAYLINE platform request failed');
    return json({error:cause.status ? cause.message : '저장소에 연결할 수 없어요. 다시 시도해 주세요.'}, cause.status || 503);
  }
}

export function accountApi(request,env,owner,enabled=true) {
  return platformApi(request,env,owner,null,async body => {
    const db = env.DB;
    if (!body) {
      const session=await platformSession(db,owner);
      return {
      id:owner, email:request.headers.get('oai-authenticated-user-email'),
      ...(enabled?session:{lastService:'work',paths:{work:session.paths.work}}), studyEnabled:enabled,
      };
    }
    const {service,path,activate} = body;
    if (service==='study'&&!enabled) throw error('DAYLINE Study 운영이 일시 중단되었어요.',503);
    if (!serviceRoute(service,path) || typeof activate !== 'boolean') throw error('서비스 경로를 확인해 주세요.');
    const writes = [db.prepare(`INSERT INTO dayline_service_routes(owner,service,path) VALUES(?,?,?)
      ON CONFLICT(owner,service) DO UPDATE SET path=excluded.path`).bind(owner,service,path)];
    if (activate) writes.push(db.prepare(`INSERT INTO dayline_service_accounts(owner,last_service) VALUES(?,?)
      ON CONFLICT(owner) DO UPDATE SET last_service=excluded.last_service`).bind(owner,service));
    await db.batch(writes);
    return {saved:true};
  });
}
