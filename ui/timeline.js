const dayMinutes = 1440;
const minuteMs = 60000;
const hstOffset = 9 * 60 * minuteMs;

export function isAllDay(event) {
  if (typeof event.all_day === 'boolean') return event.all_day;
  return [event.start_at,event.end_at].every(at=>(Date.parse(at)+hstOffset)%(dayMinutes*minuteMs)===0);
}

export function timelineLayout(events, day) {
  const startOfDay = Date.parse(day+'T00:00:00+09:00');
  const timed = [], allDay = [];
  for(const event of events){
    const start=Math.max(0,(Date.parse(event.start_at)-startOfDay)/minuteMs);
    const end=Math.min(dayMinutes,(Date.parse(event.end_at)-startOfDay)/minuteMs);
    if(!(end>start)) continue;
    if(isAllDay(event)) allDay.push(event);
    else timed.push({event,start,end});
  }
  timed.sort((a,b)=>a.start-b.start||b.end-a.end);
  let group=[], laneEnds=[], groupEnd=0;
  function finish(){
    for(const block of group) block.lanes=laneEnds.length;
    group=[];laneEnds=[];groupEnd=0;
  }
  for(const block of timed){
    if(block.start>=groupEnd) finish();
    let lane=laneEnds.findIndex(end=>end<=block.start);
    if(lane<0) lane=laneEnds.length;
    laneEnds[lane]=block.end;
    block.lane=lane;
    group.push(block);
    groupEnd=Math.max(groupEnd,block.end);
  }
  finish();
  return {timed,allDay};
}
