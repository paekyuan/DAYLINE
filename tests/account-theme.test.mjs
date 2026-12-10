import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {accountThemeApi,accountThemeAttribute} from '../lib/account-theme.js';
import {openDatabase} from '../portable/db.mjs';

test('화면 스타일은 계정별로 저장하고 이전 데이터와 분리한다', async t => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const url = 'https://dayline.example/api/account/theme';
  const call = (owner, {choice, pinned=owner, origin='https://dayline.example'}={}) => {
    const headers = new Headers({origin,'content-type':'application/json'});
    if (pinned) headers.set('x-dayline-account',pinned);
    const options = choice===undefined ? {headers} : {method:'POST',headers,body:JSON.stringify({theme:choice})};
    return accountThemeApi(new Request(url,options),{DB},owner);
  };
  assert.equal(await accountThemeAttribute(DB,null),'');
  assert.equal(await accountThemeAttribute(DB,'first'),' data-account-theme="system"');
  assert.equal((await call(null,{choice:'dark'})).status,401);
  assert.equal((await call('second',{choice:'dark',pinned:'first'})).status,409);
  assert.equal((await call('first',{choice:'dark',origin:'https://other.example'})).status,403);
  assert.equal((await call('first',{choice:'unknown'})).status,400);
  assert.deepEqual(await (await call('first',{choice:'dark'})).json(),{theme:'dark'});
  assert.equal(await accountThemeAttribute(DB,'first'),' data-account-theme="dark"');
  assert.deepEqual(await (await call('second')).json(),{theme:'system'});
  await call('first',{choice:'system'});
  assert.equal(await accountThemeAttribute(DB,'first'),' data-account-theme="system"');
});

const bootstrap = readFileSync(new URL('../ui/theme-bootstrap.js',import.meta.url),'utf8');
function browserFixture({nativeDark, guest, account}) {
  const listeners = {};
  const media = {matches:nativeDark,addEventListener:(_,callback)=>{listeners.media=callback;}};
  const root = {dataset:account===undefined?{}:{accountTheme:account},classList:{add(){},remove(){}}};
  const storage = new Map([['dayline.theme',guest]]);
  const window = {addEventListener:(event,callback)=>{listeners[event]=callback;},dispatchEvent(){}};
  runInNewContext(bootstrap,{
    document:{documentElement:root,querySelector:()=>null},
    matchMedia:query=>query.includes('reduced-motion')?{matches:true}:media,
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    window,Event
  });
  return {root,window,changeSystem(dark){media.matches=dark;listeners.media();}};
}

test('첫 렌더링과 OS 전환에 계정 선택, 게스트 선택, 시스템 기본값을 적용한다', () => {
  const signedIn=browserFixture({nativeDark:false,guest:'dark',account:'light'});
  assert.equal(signedIn.root.dataset.theme,'light');
  signedIn.changeSystem(true);
  assert.equal(signedIn.root.dataset.theme,'light');

  const guest=browserFixture({nativeDark:false,guest:'dark'});
  assert.equal(guest.root.dataset.theme,'dark');
  guest.window.daylineTheme.apply('system');
  assert.equal(guest.root.dataset.theme,'light');
  guest.changeSystem(true);
  assert.equal(guest.root.dataset.theme,'dark');

  const firstVisit=browserFixture({nativeDark:true});
  assert.equal(firstVisit.root.dataset.themePreference,'system');
  assert.equal(firstVisit.root.dataset.theme,'dark');
});
