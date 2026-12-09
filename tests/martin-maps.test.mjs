import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {coordinate,explicitMapRoute,runMap} from '../lib/martin-maps.js';

function fixture(t,current,fetchImpl){
  const DB=openDatabase(':memory:');
  t.after(()=>DB.close());
  return {env:{DB,KAKAO_REST_API_KEY:'server-key',KAKAO_MAP_JS_KEY:'js-key',DAYLINE_MAPS_PUBLIC:'true'},owner:'u',now:new Date('2026-12-05T15:30Z'),state:{customers:[],events:[]},current,fetchImpl};
}
const point=(name,x,y)=>({place_name:name,x:String(x),y:String(y),address_name:'공개 주소',place_url:'http://place.map.kakao.com/1234'});
test('real provider data becomes a live card, and only the recipe needs to be stored',async t=>{
  const ctx=fixture(t,'서울역 위치 보여줘',async(input,options)=>{
    const url=new URL(input);
    assert.equal(url.searchParams.get('query'),'서울역');
    assert.equal(url.pathname,'/v2/local/search/keyword.json');
    assert.equal(options.headers.Authorization,'KakaoAK server-key');
    return Response.json({documents:[point('서울역',126.97,37.55),{place_name:'bad',x:'',y:''}]});
  });
  const result=await runMap(ctx,{operation:'place',query:'서울역'});
  assert.equal(result.places.length,1);
  assert.equal(result.places[0].url,'https://place.map.kakao.com/1234');
  assert.deepEqual(result.recipe,{operation:'place',query:'서울역',limit:5});
});
test('private record locations require confirmation and geolocation is kept out of history',async t=>{
  const ctx=fixture(t,'내일 방문 위치 보여줘',async()=>assert.fail('unexpected request'));
  ctx.state.events=[{id:'e1',title:'상담',status:'scheduled',start_at:'2026-12-07T05:00Z',notes:'주소: 서울특별시 예시로 1'}];
  const records=await runMap(ctx,{operation:'schedule',date:'2026-12-07'});
  assert.equal(records.needsRecords,true);
  assert.equal(JSON.stringify(records).includes('예시로'),false);
  const nearby=await runMap({...ctx,current:'근처 카페'}, {operation:'nearby',query:'카페'});
  assert.ok(nearby.needsLocation);
  assert.equal(coordinate(null,0),null);
});
test('automobile routes use only measured details, with a link fallback if unavailable',async t=>{
  const ctx=fixture(t,'대곡역에서 킨텍스까지 길찾기',async(input)=>{
    const url=new URL(input);
    if(url.hostname==='apis-navi.kakaomobility.com')return Response.json({routes:[{result_code:0,
      summary:{distance:3500,duration:720},sections:[{roads:[{vertexes:[126.8,37.6,126.7,37.6]}]}]}]});
    const q=url.searchParams.get('query');
    return Response.json({documents:[point(q,q==='대곡역'?126.8:126.7,37.6)]});
  });
  assert.equal(explicitMapRoute(ctx.current)?.destination,'킨텍스');
  assert.equal(explicitMapRoute('대곡역에서 킨텍스까지 걸었어.'),null);
  const card=await runMap(ctx,{operation:'route',mode:'car',origin:'대곡역',index:1},{prior:{places:[{title:'서울역',x:126.97,y:37.55}]}});
  assert.equal(card.places[1].title,'킨텍스');
  assert.equal(card.route.distance,3500);
  assert.equal(card.route.seconds,720);
  assert.equal(card.route.path.length,2);
  assert.equal(Object.hasOwn(card.recipe,'path'),false);
});

test('walking directions honor the user mode and read the official singular route object',async t=>{
  const ctx=fixture(t,'대곡역에서 킨텍스까지 도보 길찾기',async(input)=>{
    const url=new URL(input);
    if(url.pathname.startsWith('/v2/routing/')){
      assert.equal(url.pathname,'/v2/routing/walk');
      return Response.json({status:'OK',route:{properties:{totalDistance:800,totalTime:600},
        legs:[{steps:[{path:{points:[[126.8,37.6],[126.7,37.6]]}}]}]}});
    }
    return Response.json({documents:[point(url.searchParams.get('query'),126.8,37.6)]});
  });
  const card=await runMap(ctx,{operation:'route',mode:'car'});
  assert.equal(card.route.mode,'도보');
  assert.equal(card.route.distance,800);
  assert.equal(card.route.seconds,600);
  assert.equal(card.route.path.length,2);
});

test('방문 지도는 등록된 좌표만 사용하고 차량 동선 조회 전 전송을 확인한다',async t=>{
  let calls=0;
  const ctx=fixture(t,'오늘 방문 동선을 보여줘',async input=>{
    calls++;
    const url=new URL(input);
    assert.equal(url.hostname,'apis-navi.kakaomobility.com');
    return Response.json({routes:[{result_code:0,summary:{distance:2900,duration:600},
      sections:[{roads:[{vertexes:[126.8,37.6,126.7,37.6]}]}]}]});
  });
  ctx.state.events=[
    {id:'a',title:'방문 A',status:'scheduled',start_at:'2026-12-06T01:00Z',visit:{x:126.8,y:37.6}},
    {id:'b',title:'방문 B',status:'scheduled',start_at:'2026-12-06T02:00Z',visit:{x:126.7,y:37.6}},
    {id:'c',title:'방문 C',status:'cancelled',start_at:'2026-12-06T03:00Z',visit:{x:126.9,y:37.6}},
    {id:'d',title:'방문 D',status:'scheduled',start_at:'2026-12-06T04:00Z',visit:{title:'주소 미확인'}},
    {id:'legacy',title:'일반 일정',status:'scheduled',start_at:'2026-12-06T00:00Z'}
  ];
  const positions=await runMap(ctx,{operation:'visitMap'});
  assert.deepEqual(positions.places.map(place=>place.event),['a','b']);
  assert.equal(positions.missing,1);
  const pending=await runMap(ctx,{operation:'visitRoute'});
  assert.equal(pending.needsRecords,true);
  assert.equal(calls,0);
  const route=await runMap({...ctx,confirmedLocation:true},pending.recipe,{refresh:true});
  assert.equal(calls,1);
  assert.equal(route.paths.length,1);
  assert.equal(route.route,undefined);
  assert.deepEqual(route.places.map(place=>place.event),['a','b']);
});

test('방문 조회는 KST 기준으로 이번 주 완료 상태를 집계하고 외부 AI 정책을 따른다',async t=>{
  const ctx=fixture(t,'이번 주 완료한 방문 알려줘',async()=>assert.fail('unexpected Kakao request'));
  ctx.state.events=[
    {id:'a',status:'done',start_at:'2026-11-29T15:01Z',end_at:'2026-11-29T16:00Z',visit:{title:'비승인 장소'}},
    {id:'b',status:'scheduled',start_at:'2026-12-06T01:00Z',visit:{title:'아직 예정'}},
    {id:'c',status:'done',start_at:'2026-12-06T15:00Z',visit:{title:'다음 주'}}
  ];
  const result=await runMap(ctx,{operation:'visitInfo',week:true,visitStatus:'done'});
  assert.equal(result.visitFacts.count,1);
  assert.equal(result.visitFacts.visits[0].start,'2026-11-29T15:01Z');
  assert.equal(JSON.stringify(result.visitFacts).includes('비승인 장소'),false);
});
