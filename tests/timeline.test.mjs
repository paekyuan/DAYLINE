import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineLayout} from '../ui/timeline.js';
import {apply,initialState} from '../lib/domain.js';

test('timeline splits overlap, clips overnight events and excludes the exclusive end',()=>{
  const event=(id,start_at,end_at,all_day)=>({id,start_at,end_at,all_day});
  const rows=[
    event('overnight','2026-11-30T22:00+09:00','2026-12-01T01:30+09:00'),
    event('overlap','2026-12-01T01:00+09:00','2026-12-01T02:00+09:00'),
    event('all-day','2026-12-01T00:00+09:00','2026-12-02T00:00+09:00'),
    event('excluded','2026-11-30T00:00+09:00','2026-12-01T00:00+09:00'),
  ];
  const {timed,allDay}=timelineLayout(rows,'2026-12-01');
  assert.deepEqual(allDay.map(e=>e.id),['all-day']);
  assert.deepEqual(timed.map(({start,end,lane,lanes})=>[start,end,lane,lanes]),[[0,90,0,2],[60,120,1,2]]);
  assert.deepEqual(timelineLayout(rows,'2026-12-02'),{timed:[],allDay:[]});
});

test('event type and all-day state survive persistence model and task notes retain newlines',()=>{
  const start_at='2026-12-01T00:00:00+09:00',end_at='2026-12-02T00:00:00+09:00';
  const events=apply(initialState(),{op:'save',type:'events',data:{title:'테스트',start_at,end_at,all_day:true,event_type:'contract'}});
  assert.equal(events.events[0].all_day,true);
  assert.equal(events.events[0].event_type,'contract');
  const reason='자료 준비\n담당자 확인';
  const tasks=apply(events,{op:'save',type:'tasks',data:{title:'업무',reason}});
  assert.equal(tasks.tasks[0].reason,reason);
});
