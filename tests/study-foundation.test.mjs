import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../portable/db.mjs';
import {accountApi} from '../lib/platform.js';
import {studyApi} from '../lib/study.js';
import {handleApi} from '../lib/api.js';
import {widgetResource} from '../lib/widgets.js';
import {newStudyWidget,studyGrid,defaultStudyWidgets} from '../ui/study-widgets.js';

const origin = 'https://dayline.example';
const platform = '/api/account/platform';
const settings = '/api/study/settings';
const workState = '/api/state';

function fixture(t) {
  const env = {DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex')};
  t.after(()=>env.DB.close());
  async function call(path,{owner='owner-a',expected=owner,scope=path.startsWith('/api/study/')?'study':null,body,source=origin}={}) {
    const headers = {'Content-Type':'application/json',Origin:source};
    if (owner) headers['oai-authenticated-user-id'] = owner;
    if (expected) headers['x-dayline-account'] = expected;
    if (scope) headers['x-dayline-service'] = scope;
    const request = new Request(origin+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
    const response = path===platform ? await accountApi(request,env,owner)
      : path.startsWith('/api/study/') ? await studyApi(request,env,owner)
      : await handleApi(request,env);
    return {status:response.status, packet:await response.json()};
  }
  return {env,call};
}

test('신규 계정과 기존 Work 계정을 구분하며 마지막 서비스와 화면을 계정별로 저장한다',async t=>{
  const {call} = fixture(t);
  assert.equal((await call(platform)).packet.lastService,null);
  const write = await call('/api/action',{body:{version:0,command:{op:'save',type:'tasks',data:{title:'이전 Work 업무'}}}});
  assert.equal(write.status,200);
  assert.equal((await call(platform)).packet.lastService,'work');
  for (const [service,path,activate] of [['work','/work#customers',true],['study','/study/focus',true],['work','/work#radar',false]]) {
    assert.equal((await call(platform,{body:{service,path,activate}})).status,200);
  }
  const {lastService,paths} = (await call(platform)).packet;
  assert.equal(lastService,'study');
  assert.deepEqual(paths,{work:'/work#radar',study:'/study/focus'});
  assert.equal((await call(platform,{owner:'owner-b'})).packet.lastService,null);
  assert.equal((await call(platform,{body:{service:'study',path:'/work#customers',activate:true}})).status,400);
});

test('Study API는 공통 인증, 계정 일치, 서비스 범위와 쓰기 출처를 확인한다',async t=>{
  const {call} = fixture(t);
  assert.equal((await call(settings,{owner:null})).status,401);
  assert.equal((await call(settings,{scope:'work'})).status,403);
  assert.equal((await call(settings,{scope:null})).status,403);
  assert.equal((await call(settings,{owner:'owner-b',expected:'owner-a'})).status,409);
  assert.equal((await call(settings,{source:'https://other.example',body:{}})).status,403);
  assert.equal((await call('/api/study/martin?owner=owner-a')).packet.historyScope,'martin-study');
  assert.deepEqual((await call('/api/study/martin')).packet.tools,[]);
  assert.equal((await call('/api/study/martin',{body:{operation:'use-work-data'}})).status,404);
});

test('Study 위젯 저장은 비파괴적이고 동시 수정·다른 계정·Work 위젯을 격리한다',async t=>{
  const {env,call} = fixture(t);
  await call('/api/action',{body:{version:0,command:{op:'save',type:'tasks',data:{title:'기존 업무'}}}});
  const workLayout = {version:3,widgets:[{id:'work-note',kind:'note',color:'white',settings:{},sizes:{},positions:{}}]};
  await widgetResource(env,'owner-a','layout-v3',{revision:0,value:workLayout},new Date());
  const before = (await call(workState)).packet;
  const widget = newStudyWidget('clock');
  const draft = {welcomeDismissed:true,widgets:[widget]};
  assert.equal(studyGrid.placeWidget(draft,'phone',widget.id,{x:1,y:2},1),true);
  assert.equal(studyGrid.placeWidget(draft,'phone',widget.id,{x:2,y:2},1),false);
  const body = {revision:0,value:draft};
  const results = await Promise.all([call(settings,{body}),call(settings,{body})]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  assert.deepEqual((await call(settings)).packet,{value:draft,revision:1});
  assert.deepEqual((await call(settings,{owner:'owner-b'})).packet,{value:{welcomeDismissed:false,widgets:defaultStudyWidgets()},revision:0});
  assert.equal((await call(settings,{body:{revision:1,value:{...draft,widgets:[{...widget,id:'note',kind:'note'}]}}})).status,400);
  const stored = await env.DB.prepare('SELECT payload FROM dayline_study_settings').first();
  assert.ok(!stored.payload.includes('clock'));
  assert.deepEqual((await widgetResource(env,'owner-a','layout-v3',null,new Date())).value,workLayout);
  assert.deepEqual((await call(workState)).packet,before);
});

test('Study 프로필은 공통 계정 정보만 공유하며 Work MARTIN 개인화를 분리한다',async t=>{
  const {call}=fixture(t);
  const edit=await call('/api/study/profile',{body:{section:'profile',revision:0,name:'공유 프로필',profession:'',organization:''}});
  assert.equal(edit.status,200);
  assert.equal((await call('/api/profile')).packet.profile.name,'공유 프로필');
  const work=await call('/api/profile',{body:{section:'preferences',revision:1,enabled:true,about:'Work 개인 설정',style:'Work 표현 방식'}});
  assert.equal(work.status,200);
  const study=(await call('/api/study/profile')).packet.profile;
  assert.equal(study.name,'공유 프로필');
  for(const key of ['about','style','enabled'])assert.ok(!Object.hasOwn(study,key));
  assert.equal((await call('/api/study/profile',{body:{section:'preferences',revision:2,enabled:false,about:'',style:''}})).status,403);
});
