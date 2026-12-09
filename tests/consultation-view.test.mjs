import test from 'node:test';
import assert from 'node:assert/strict';
import {consultationGroups,consultationViews} from '../ui/consultation-view.js';

const customers=[{id:'a',name:'테스트 고객'}];
const rows=[
 {id:'1',customer_id:'a',date:'2026-12-01',channel:'전화',summary:'보장 범위 확인'},
 {id:'2',customer_id:'a',date:'2026-12-02',channel:'온라인',summary:'설계안 전달'},
 {id:'3',customer_id:'a',date:'2026-12-02',channel:'문자',summary:'서류 확인',time:'11:00'}
];

test('consultation history searches customer and original text, sorting by date and preserving legacy channels',()=>{
 const grouped=consultationGroups(rows,customers,{query:' 테스트 고객 '});
 assert.deepEqual([...grouped].map(([date,list])=>[date,list.map(note=>note.id)]),[
   ['2026-12-02',['3','2']],['2026-12-01',['1']]
 ]);
 assert.deepEqual(consultationGroups(rows,customers,{channel:'기타',query:'설계안'}).get('2026-12-02'),[rows[1]]);
 assert.equal(consultationGroups(rows,customers,{channel:'방문'}).size,0);
 assert.equal(rows[1].channel,'온라인');
});

test('consultation list uses a current summary and detail preserves the original independently',()=>{
 const view=consultationViews({
   esc:value=>String(value??'').replaceAll('<','&lt;'),dat:(key,value)=>'data-'+key+'="'+value+'"',
   act:()=>'',formatDate:String
 });
 const summary='원문 첫 줄\n<원문 두 번째 줄>';
 const row={...rows[0],summary,analysis:{customer_requests:['비교 요청']}};
 assert.match(view.row(row,'테스트 고객'),/MARTIN 요약.*비교 요청/s);
 assert.doesNotMatch(view.row(row,'테스트 고객'),/원문 첫 줄/);
 assert.match(view.row({...row,analysis:{...row.analysis,stale:true}},'테스트 고객'),/이전 MARTIN 요약.*원문 첫 줄/s);
 assert.match(view.detail(row,'테스트 고객'),/상담 원문.*원문 첫 줄\n&lt;원문 두 번째 줄>.*MARTIN 요약/s);
 assert.match(view.channels('온라인'),/value="온라인" checked/);
});

test('stored summary uses one disclosure and keeps retry outside its header',()=>{
 const view=consultationViews({esc:String,dat:()=>'',act:()=>'',formatDate:String});
 const analysis={customer_requests:['비교 요청'],consultation_and_promises:['금요일 발송'],reference_notes:['문자 안내']};
 const summary=view.summary(analysis,{retry:'<button>다시 요약하기</button>'});
 assert.match(summary,/<details[^>]* open>/);
 assert.match(summary,/<\/summary>.*고객 요청사항.*상담 및 약속 내용.*참고사항.*다시 요약하기/s);
 assert.doesNotMatch(summary,/<summary[^>]*>[^]*?data-act=/);
 assert.equal((summary.match(/class="ds-list ds-ai-summary"/g)||[]).length,1);
});

test('consultation radio group shares the native single-select markup',()=>{
 const view=consultationViews({esc:String,dat:()=>'',act:()=>'',formatDate:String});
 const html=view.channels('온라인');
 assert.match(html,/<fieldset class="ds-radio wide"><legend>상담 채널<\/legend>/);
 assert.equal((html.match(/type="radio" name="channel"/g)||[]).length,5);
 assert.equal((html.match(/ checked/g)||[]).length,1);
});
