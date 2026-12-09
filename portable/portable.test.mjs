import {test} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { passwordHash, makeAuth } from './auth.mjs';
import { openDatabase } from './db.mjs';
import { makeServer } from './server.mjs';

const email = 'test@example.invalid';
const password = 'fictional test login';
const hash = await passwordHash(password);

test('SQLite migrations, restart persistence and atomic D1 result rollback', async t => {
  const temp = mkdtempSync(join(tmpdir(),'dayline-db-'));
  t.after(() => rmSync(temp,{recursive:true,force:true}));
  const migrations = join(temp,'migrations');
  mkdirSync(migrations);
  const source = join(migrations,'0000.sql');
  writeFileSync(source,'CREATE TABLE demo(id INTEGER PRIMARY KEY, name TEXT NOT NULL);');
  const file = join(temp,'db.sqlite');
  let db = openDatabase(file,migrations);
  const add = db.prepare('INSERT INTO demo(id,name) VALUES (?,?)');
  const run = await add.bind(1,'가상 고객').run();
  assert.equal(run.meta.changes,1);
  await assert.rejects(db.batch([add.bind(2,'추가'),add.bind(1,'충돌')]));
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM demo').first('n'),1);
  const read = await db.batch([db.prepare('SELECT name FROM demo')]);
  assert.equal(read[0].results[0].name,'가상 고객');
  db.close();
  db = openDatabase(file,migrations);
  assert.equal((await db.prepare('SELECT name FROM demo WHERE id=?').bind(1).first()).name,'가상 고객');
  db.close();
  writeFileSync(source,'CREATE TABLE changed(id);');
  assert.throws(() => openDatabase(file,migrations),/변경/);
});

test('login throttle, opaque secure cookies and expiration', async () => {
  let now = 1000;
  const auth = makeAuth(email,hash,true,() => now);
  for (let i=0;i<8;i++) assert.equal((await auth.login('peer',email,'bad')).status,401);
  assert.equal((await auth.login('peer',email,password)).status,429);
  now += 600001;
  const session = await auth.login('peer',email,password);
  assert.match(session.cookie,/__Host-dayline=/);
  assert.match(session.cookie,/Secure/);
  assert.match(session.cookie,/HttpOnly/);
  assert.ok(auth.authenticated(session.cookie.split(';')[0]));
  now += 8*60*60*1000;
  assert.equal(auth.authenticated(session.cookie),false);
});

test('HTTP boundary checks origin, denies forged identity, forwards trusted authenticated owner, revokes session', async t => {
  const temp = mkdtempSync(join(tmpdir(),'dayline-ui-'));
  writeFileSync(join(temp,'index.html'),'<p>가상 데이터</p>');
  t.after(() => rmSync(temp,{recursive:true,force:true}));
  const origin = 'http://localhost';
  const server = makeServer({origin, email, hash, env:{}, uiDirectory:temp, api:async request => {
    assert.equal(request.headers.get('oai-authenticated-user-id'),'portable-owner');
    assert.equal(request.headers.get('authorization'),null);
    return Response.json({ok:true});
  }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  async function call(path, options = {}) {
    const headers = {Host:'localhost',...options.headers};
    if (options.body instanceof URLSearchParams) headers['content-type']='application/x-www-form-urlencoded';
    return new Promise((resolve,reject) => {
      const req = httpRequest({hostname:'127.0.0.1',port:server.address().port,path,method:options.method,headers},async res => {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers}));
      });
      req.on('error',reject);
      req.end(options.body?.toString());
    });
  }
  const forgery = {'oai-authenticated-user-id':'another-user','Authorization':'Bearer dummy'};
  assert.equal((await call('/api/state',{headers:forgery})).status,401);
  assert.equal((await call('/login',{headers:{Host:'invalid.example'}})).status,400);
  const form = new URLSearchParams({email,password});
  assert.equal((await call('/login',{method:'POST',body:form,headers:{Origin:'https://elsewhere.invalid'}})).status,403);
  const login = await call('/login',{method:'POST',body:form,headers:{Origin:origin}});
  assert.equal(login.status,303);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.deepEqual(await (await call('/api/state',{headers:{...forgery,Cookie:cookie}})).json(),{ok:true});
  assert.equal((await call('/api/action',{method:'POST',headers:{Cookie:cookie}})).status,403);
  assert.equal((await call('/api/run-due',{headers:{Cookie:cookie}})).status,404);
  assert.equal((await call('/logout',{method:'POST',headers:{Cookie:cookie,Origin:origin}})).status,303);
  assert.equal((await call('/api/state',{headers:{Cookie:cookie}})).status,401);
});
