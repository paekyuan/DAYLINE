import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {handleApi} from '../lib/api.js';
import {publicSearchQuery,runWebSearch,searchStorage} from '../lib/martin-search.js';

const results=[
  {title:'공식 보도자료',url:'https://www.fss.or.kr/news',snippet:'공개 보도자료',published_at:'2026-12-01'},
  {title:'중복',url:'https://www.fss.or.kr/news'},
  {title:'잘못된 출처',url:'javascript:alert(1)'},
];

test('public queries exclude customer details and invented terms',()=>{
  const state={customers:[{name:'홍길동',phone:'01012345678'}]};
  assert.equal(publicSearchQuery('금융감독원 보도자료','금융감독원 보도자료 찾아 줘',state),'금융감독원 보도자료');
  assert.equal(publicSearchQuery('홍길동 보도자료','홍길동 보도자료 찾아 줘',state),null);
  assert.equal(publicSearchQuery('추가 보도자료','금융감독원 보도자료 찾아 줘',state),null);
});

test('search uses server authentication, records free usage and stops after exhaustion',async t=>{
  const DB=openDatabase(':memory:');
  t.after(()=>DB.close());
  const env={DB,KEENABLE_API_KEY:'fixture'};
  await searchStorage(DB);
  const settings={env,owner:'owner',query:'공개 보도자료',fetchImpl:async(url,options)=>{
    assert.equal(url,'https://api.keenable.ai/v1/search');
    assert.equal(options.headers['X-API-Key'],'fixture');
    assert.equal(JSON.parse(options.body).max_results,5);
    return Response.json({results,usage:{paid:false}});
  }};
  assert.equal((await runWebSearch(settings)).sources.length,1);
  await assert.rejects(runWebSearch({...settings,fetchImpl:async()=>new Response(null,{status:402})}),/무료 웹 검색 한도/);
  await assert.rejects(runWebSearch({...settings,fetchImpl:async()=>assert.fail('must stop at exhausted quota')}),/한도/);
});

test('native tool search stores verified sources, preserves session history, and sums both inference calls',async t=>{
  const DB=openDatabase(':memory:');
  t.after(()=>DB.close());
  const env={DB,DAYLINE_DATA_KEY:'a'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture',
    KEENABLE_API_KEY:'fixture',DAYLINE_CONSOLE_OWNER_ID:'u'};
  let ai=0,searches=0;
  const usage={prompt_tokens:50,completion_tokens:20};
  const mock=async(url,{body})=>{
    if(url.startsWith('https://api.keenable.ai')){
      searches++;
      return Response.json({results,usage:{paid:false}});
    }
    const request=JSON.parse(body);
    ai++;
    if(request.tools&&request.tool_choice!=='auto')return Response.json({choices:[{finish_reason:'tool_calls',
      message:{tool_calls:[{function:{name:'search_public_web',arguments:'{"query":"금융감독원 보도자료"}'}}]}}],usage});
    if(url.includes('/ai/run/'))return Response.json({result:{response:'공개 보도자료가 있어요. [W1] [W90]',usage}});
    return Response.json({choices:[{finish_reason:'stop',message:{content:ai===1?'안녕!':'공개 보도자료가 있어요. [W1] [W90]'}}],usage});
  };
  const request=(body,query='')=>handleApi(new Request('https://example.com/api/chat/sessions'+query,{
    method:body?'POST':'GET',headers:{'oai-authenticated-user-id':'u','content-type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})
  }),env,new Date(),mock);
  const id=crypto.randomUUID();
  assert.equal((await request({id,op:'create'})).ok,true);
  assert.equal((await request({id,op:'send',messageId:crypto.randomUUID(),content:'안녕'})).ok,true);
  assert.equal(ai,1);
  assert.equal(searches,0);
  const response=await request({id,op:'send',messageId:crypto.randomUUID(),content:'금융감독원 보도자료 찾아 줘',webSearch:true});
  const body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body));
  assert.equal(ai,3);
  assert.equal(searches,1);
  const turn=body.turns.at(-1);
  assert.match(turn.assistant,/\[1\]/);
  assert.doesNotMatch(turn.assistant,/90/);
  assert.equal(turn.web.sources[0].url,'https://www.fss.or.kr/news');
  assert.equal(Object.hasOwn(turn.web.sources[0],'snippet'),false);
  assert.deepEqual((await (await request(null,'?id='+id)).json()).turns.at(-1).web,turn.web);
  const charges=await DB.prepare('SELECT charged FROM ai_usage_requests ORDER BY charged').all();
  assert.deepEqual(charges.results.map(row=>row.charged),[110,220]);
});
