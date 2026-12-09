import test from 'node:test';
import assert from 'node:assert/strict';
import {registry,emptyLayout,columns} from '../ui/widget-registry-grid.js';
import {packWidgets,placeWidget,migrateLayout,widgetDimensions} from '../ui/widget-layout-grid.js';
import {widgetResource,widgetValue,widgetBriefing,widgetWeather} from '../lib/widgets.js';
import {openDatabase} from '../portable/db.mjs';
import {freeWindows,weatherCondition} from '../ui/widget-views-weather.js';

const now=new Date('2026-12-06T02:00Z');
function database(t){
 const DB=openDatabase(':memory:');
 t.after(()=>DB.close());
 return {DB,DAYLINE_DATA_KEY:'ab'.repeat(32)};
}
test('47 registry entries and every supported size can fit each grid without overlap',()=>{
 assert.equal(Object.keys(registry).length,47);
 assert.equal(Object.values(registry).some(w=>w.name.includes('타이머')),false);
 for(const device of Object.keys(columns))for(const nth of [0,1,2]){
   const widgets=Object.values(registry).map((w,i)=>({id:'test-'+i,kind:w.id,sizes:{[device]:w.sizes[nth%w.sizes.length]},positions:{[device]:{x:2,y:0}}}));
   const result=[...packWidgets(widgets,device).values()];
   for(const [i,a] of result.entries()){
     assert.ok(a.x+a.w<=columns[device]);
     assert.ok(Number.isInteger(a.h)&&a.h>=1&&a.h<=4);
     assert.ok(a.w!==1||a.h!==2);
     assert.ok(result.slice(i+1).every(b=>a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y));
   }
 }
 const layout=emptyLayout();
 placeWidget(layout,'desktop','default-5',{x:0,y:12},5);
 const desktop={...layout.widgets[5].positions.desktop};
 placeWidget(layout,'phone','default-5',{x:0,y:14},1);
 assert.deepEqual(layout.widgets[5].positions.desktop,desktop);
 assert.equal(layout.widgets[5].sizes.desktop,5);
 assert.equal(layout.widgets[5].sizes.phone,1);
});
test('separate owner-scoped encrypted resources, stale writes, and removing a note tile',async t=>{
 const env=database(t),layout=emptyLayout();
 const r=await widgetResource(env,'owner','layout-v3',{value:layout,revision:0},now);
 await widgetResource(env,'owner','note',{value:{text:'겉으로 나오면 안 되는 메모'},revision:0},now);
 assert.deepEqual(await widgetResource(env,'another','note',null,now),{revision:0,value:null});
 await assert.rejects(widgetResource(env,'owner','layout-v3',{value:layout,revision:0},now),{status:409});
 await widgetResource(env,'owner','layout-v3',{value:{...layout,widgets:[]},revision:r.revision},now);
 assert.equal((await widgetResource(env,'owner','note',null,now)).value.text,'겉으로 나오면 안 되는 메모');
 const row=await env.DB.prepare('SELECT payload FROM widget_resources WHERE id=?').bind('note').first();
 assert.equal(row.payload.includes('메모'),false);
});
test('widget validation rejects unknown types, unsupported sizes and unsafe web links',()=>{
 const layout=emptyLayout();
 layout.widgets[0].kind='timer';
 assert.throws(()=>widgetValue('layout-v3',layout));
 assert.throws(()=>widgetValue('links',{links:[{title:'X',url:'javascript:alert(1)',icon:'book'}]}));
 assert.throws(()=>widgetValue('weather',{region:'__proto__'}));
 assert.throws(()=>widgetValue('countdown',{title:'X',date:'2026-02-30'}));
});
test('free time excludes elapsed hours and union of overlapping real events',()=>{
 const events=[{start_at:'2026-12-06T02:15Z',end_at:'2026-12-06T03:15Z'},{start_at:'2026-12-06T03:00Z',end_at:'2026-12-06T04:00Z'}];
 const windows=freeWindows(events,'2026-12-06',now,'09:00','15:00');
 assert.deepEqual(windows.map(([a,b])=>(b-a)/60000),[15,120]);
});
test('briefing caches actual generation and clears failed-generation lease',async t=>{
 const env=database(t);
 let called=0;
 await assert.rejects(widgetBriefing(env,'owner','2026-12-06',now,async()=>{throw Error('failed');}),/failed/);
 const generate=async()=>{called++;return '실제 공급자 응답';};
 const results=await Promise.allSettled([1,2].map(()=>widgetBriefing(env,'owner','2026-12-06',now,generate)));
 assert.ok(results.some(r=>r.status==='fulfilled'));
 assert.equal(called,1);
 await widgetBriefing(env,'owner','2026-12-06',now,generate);
 assert.equal(called,1);
});

test('weather caches a normalized forecast through Expires and revalidates with Last-Modified',async t=>{
 const env={...database(t),DAYLINE_WEATHER_CONTACT:'weather@example.com'};
 const after=hours=>new Date(+now+hours*3600000);
 const modified=new Date(+now-60000).toUTCString();
 const time=after(1).toISOString();
 let calls=0;
 const upstream=async(url,{headers})=>{
   assert.equal(url,'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=37.5665&lon=126.978');
   assert.equal(headers['User-Agent'],'DAYLINE/1.0 weather@example.com');
   if(++calls===1){
     assert.equal(headers['If-Modified-Since'],undefined);
     return Response.json({properties:{timeseries:[
       {time,data:{instant:{details:{air_temperature:8.5}},next_6_hours:{summary:{symbol_code:'cloudy'}}}},
       {time,data:{instant:{details:{air_temperature:null}}}}
     ]}},{headers:{Expires:after(5).toUTCString(),'Last-Modified':modified}});
   }
   assert.equal(headers['If-Modified-Since'],modified);
   return new Response(null,{status:304,headers:{Expires:after(6).toUTCString()}});
 };
 const forecast=await widgetWeather(env,'seoul',now,upstream);
 assert.deepEqual(forecast,{at:now.toISOString(),hours:[{at:time,temp:8.5,symbol:'cloudy'}]});
 assert.deepEqual(await widgetWeather(env,'seoul',after(4),upstream),forecast);
 assert.equal(calls,1);
 assert.deepEqual(await widgetWeather(env,'seoul',after(5),upstream),forecast);
 assert.deepEqual(await widgetWeather(env,'seoul',after(7),upstream),forecast);
 assert.equal(calls,2);
});

test('weather reserves one request per region even during concurrent calls and provider failures',async t=>{
 const env={...database(t),DAYLINE_WEATHER_CONTACT:'weather@example.com'};
 let started,finish,calls=0;
 const requested=new Promise(resolve=>{started=resolve;});
 const upstream=()=>{
   calls++;
   return new Promise(resolve=>{finish=resolve;started();});
 };
 const first=widgetWeather(env,'goyang',now,upstream);
 await requested;
 await assert.rejects(widgetWeather(env,'goyang',now,upstream),{status:503});
 finish(new Response(null,{status:429,headers:{'Retry-After':'14400'}}));
 await assert.rejects(first,{status:503});
 const justOverThreeHours=new Date(+now+3.5*3600000);
 await assert.rejects(widgetWeather(env,'goyang',justOverThreeHours,upstream),{status:503});
 assert.equal(calls,1);
 const later=new Date(+now+5*3600000);
 await assert.rejects(widgetWeather(env,'goyang',later,async()=>{calls++;throw Error('timeout');}),{status:503});
 await assert.rejects(widgetWeather(env,'goyang',new Date(+later+2*3600000),upstream),{status:503});
 assert.equal(calls,2);
});

test('MET Norway condition graphics follow the actual weather symbol',()=>{
 assert.deepEqual(weatherCondition('clearsky_night'),{graphic:'clear',label:'맑음',night:true});
 assert.equal(weatherCondition('partlycloudy_day').graphic,'partly');
 assert.equal(weatherCondition('heavyrainshowersandthunder_day').graphic,'thunder');
 assert.equal(weatherCondition('lightsleetshowers_night').graphic,'sleet');
 assert.equal(weatherCondition('heavysnow').graphic,'snow');
 assert.equal(weatherCondition('rain').graphic,'rain');
 assert.equal(weatherCondition('fog').graphic,'fog');
 assert.equal(weatherCondition(undefined).graphic,null);
});

test('all registered widget views render for every supported size without needing network data',async()=>{
 const {renderWidget}=await import('../ui/widget-views-weather.js');
 globalThis.document={createElement(tag){return {
   tag,children:[],dataset:{},classList:{add(){}},style:{setProperty(){}},append(...nodes){this.children.push(...nodes);},
   setAttribute(){},insertAdjacentHTML(){}
 };}};
 try{
   const state={customers:[],events:[],tasks:[],consultations:[],message_drafts:[]};
   for(const def of Object.values(registry))for(const size of def.sizes){
     const view=renderWidget(def.id,size,{state,now,value:{},external:{},act:{icon:()=>''},preview:true});
     assert.ok(view?.tag,def.id+' '+size);
   }
 }finally{delete globalThis.document;}
});


test('default statistics and detailed widgets align on one grid',()=>{
 const layout=emptyLayout(), positions=[...packWidgets(layout.widgets,'desktop').values()];
 assert.deepEqual(positions.map(({x,y,w,h})=>[x,y,w,h]),[
   [0,0,1,1],[1,0,1,1],[2,0,1,1],[3,0,1,1],[4,0,1,1],[0,1,3,2],[3,1,2,2],[0,3,5,3],[0,6,3,2],[3,6,2,2]
 ]);
 assert.deepEqual(widgetValue('layout-v3',layout),layout);
});
test('migration preserves customized IDs, color and each device selection while retaining the v1 resource',async t=>{
 const env=database(t);
 const legacy={version:1,widgets:[
  {id:'my-map',kind:'visit-map',color:'sage',sizes:{desktop:'L',tablet:'M'},positions:{desktop:{x:4,y:6}},settings:{}},
  {id:'my-note',kind:'note',color:'sand',sizes:{phone:'S'},positions:{phone:{x:2,y:0}},settings:{}}
 ]};
 await widgetResource(env,'owner','layout',{revision:0,value:legacy},now);
 const migrated=migrateLayout(legacy);
 assert.equal(migrated.widgets[0].sizes.desktop,4);
 assert.equal(migrated.widgets[0].sizes.tablet,3);
 assert.equal(migrated.widgets[1].sizes.phone,1);
 assert.equal(migrated.widgets[0].color,'sage');
 assert.deepEqual(migrateLayout({version:1,widgets:[]}).widgets,[]);
 await widgetResource(env,'owner','layout-v3',{revision:0,value:migrated},now);
 assert.deepEqual((await widgetResource(env,'owner','layout',null,now)).value,legacy);
});


test('short cards fill the space beside tall widgets and moving a tall widget preserves clear neighbors',()=>{
 const widget=(id,kind,size,position)=>({id,kind,color:'sage',settings:{},
   sizes:{desktop:size},positions:position?{desktop:position}:{}});
 const layout={version:3,widgets:[
   widget('weather','weather',2,{x:0,y:0}),
   widget('count','customers',1,{x:2,y:0}),
   widget('search','search',1,{x:3,y:0}),
   widget('quick','create',1,{x:4,y:0}),
   widget('gap','search',1)
 ]};
 const packed=packWidgets(layout.widgets,'desktop');
 assert.deepEqual(packed.get('weather'),{x:0,y:0,size:2,w:2,h:2});
 assert.deepEqual(packed.get('search'),{x:3,y:0,size:1,w:1,h:1});
 assert.deepEqual(packed.get('gap'),{x:2,y:1,size:1,w:1,h:1});
 assert.equal(placeWidget(layout,'desktop','weather',{x:2,y:0},2),false);
 assert.equal(placeWidget(layout,'desktop','weather',{x:0,y:2},2),true);
 assert.deepEqual(packWidgets(layout.widgets,'desktop').get('quick'),packed.get('quick'));
 const resized=packWidgets(layout.widgets,'desktop');
 assert.deepEqual(resized.get('weather'),{x:0,y:2,size:2,w:2,h:2});
 assert.equal(resized.get('search').y,0);
 assert.deepEqual(widgetDimensions('weather',4,'phone'),{size:4,w:2,h:4});
 assert.deepEqual(widgetDimensions('weather',4,'tablet'),{size:4,w:4,h:4});
});

test('migration keeps existing desktop columns and tile settings while expanding stored rows',async t=>{
 const env=database(t);
 const legacy={version:2,widgets:[
   {id:'search',kind:'search',color:'blue',settings:{},sizes:{desktop:1},positions:{desktop:{x:0,y:0},tablet:{x:0,y:0}}},
   {id:'weather',kind:'weather',color:'sage',settings:{},sizes:{desktop:2},positions:{desktop:{x:1,y:0}}},
   {id:'note',kind:'note',color:'white',settings:{},sizes:{desktop:2},positions:{desktop:{x:1,y:1},tablet:{x:2,y:2}}}
 ]};
 await widgetResource(env,'owner','layout-v2',{value:legacy,revision:0},now);
 const updated=migrateLayout(legacy);
 assert.equal(updated.version,3);
 assert.deepEqual(updated.widgets.map(w=>w.positions.desktop),[{x:0,y:0},{x:1,y:0},{x:1,y:2}]);
 assert.equal(updated.widgets[1].color,'sage');
 assert.deepEqual(updated.widgets[1].sizes,{desktop:2});
 await widgetResource(env,'owner','layout-v3',{value:updated,revision:0},now);
 assert.deepEqual((await widgetResource(env,'owner','layout-v2',null,now)).value,legacy);
 assert.deepEqual((await widgetResource(env,'owner','layout-v3',null,now)).value,updated);
});

test('a newly added 2x1 widget fills vacant tracks without moving existing widgets',()=>{
 const widgets=[
  {id:'visit',kind:'next-visit',sizes:{desktop:1},positions:{desktop:{x:0,y:0}}},
  {id:'weather',kind:'weather',sizes:{desktop:2},positions:{desktop:{x:1,y:0}}},
  {id:'search',kind:'search',sizes:{desktop:1},positions:{desktop:{x:3,y:18}}}
 ];
 widgets.push({id:'new',kind:'search',sizes:{desktop:2},positions:{}});
 const packed=packWidgets(widgets,'desktop');
 assert.deepEqual(packed.get('visit'),{x:0,y:0,w:1,h:1,size:1});
 assert.deepEqual(packed.get('weather'),{x:1,y:0,w:2,h:2,size:2});
 assert.deepEqual(packed.get('search'),{x:3,y:18,w:1,h:1,size:1});
 assert.deepEqual(packed.get('new'),{x:3,y:0,w:2,h:1,size:2});
});

test('retired schedule widgets disappear from stored layouts without moving surviving widgets',async t=>{
 const env=database(t);
 const original={version:3,widgets:[
   {id:'timeline',kind:'timeline',color:'white',settings:{},sizes:{desktop:5},positions:{desktop:{x:0,y:0}}},
   {id:'note',kind:'note',color:'sage',settings:{},sizes:{desktop:1},positions:{desktop:{x:1,y:3}}}
 ]};
 const restored=migrateLayout(original);
 assert.deepEqual(restored.widgets,[original.widgets[1]]);
 assert.equal(widgetDimensions('note',1,'desktop').h,1);
 const {value}=await widgetResource(env,'owner','layout-v3',{value:original,revision:0},now);
 assert.deepEqual(value,restored);
});
