export const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const validClock=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const local=value=>new Date(Date.parse(value)+32400000).toISOString().slice(0,16);
export const offsetDay=(day,days)=>new Date(Date.parse(day)+86400000*days).toISOString().slice(0,10);
const clock=(hour,minute)=>String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
const clockPattern=/(?<![\d:])(오전|오후|아침|저녁|밤)?\s*(\d{1,2})(?::([0-5]\d)(?!\d)|\s*시(?!간)(?:\s*(?:([0-5]?\d)\s*분|(반)))?)/gu;

export function explicitTimes(source) {
  const values=[];
  for(const match of source.normalize('NFKC').matchAll(clockPattern)){
    const [,period,rawHour,colon,minutes,half]=match;
    let hour=Number(rawHour);
    if(hour>23||period&&(!hour||hour>12))continue;
    if(period)hour=hour%12+(['오후','저녁','밤'].includes(period)?12:0);
    values.push({hour,minute:Number(colon||minutes||(half?30:0)),period,index:match.index,end:match.index+match[0].length});
  }
  if(!values.length)return null;
  const [first,second]=values;
  const start=clock(first.hour,first.minute);
  if(!second)return {start,end:null};
  const between=source.normalize('NFKC').slice(first.end,second.index);
  if(!/^\s*(?:부터|~|～|∼|[-–—])\s*(?:다음\s*날\s*)?$/u.test(between))return {start,end:null};
  let endHour=second.hour;
  if(!second.period&&first.period&&endHour<12&&first.hour>=12)endHour+=12;
  const end=clock(endHour,second.minute);
  return {start,end:end>start||end==='00:00'&&start!==end||/다음\s*날/u.test(between)?end:null};
}

export function explicitDeadline(source,reference) {
  const iso=source.match(/(\d{4}-\d{2}-\d{2})\s*(?:까지|마감|기한)/u)?.[1];
  if(validDay(iso))return iso;
  const korean=source.match(/(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*(?:까지|마감|기한)/u);
  if(!korean)return '';
  const date=(korean[1]||reference.slice(0,4))+'-'+korean[2].padStart(2,'0')+'-'+korean[3].padStart(2,'0');
  return validDay(date)?date:'';
}

export function eventWindow(day,times) {
  if(!times)return {start_at:day+'T00:00:00+09:00',end_at:offsetDay(day,1)+'T00:00:00+09:00',all_day:true,time_unspecified:true,start_only:false};
  const start_at=day+'T'+times.start+':00+09:00';
  const end_at=times.end?(times.end<=times.start?offsetDay(day,1):day)+'T'+times.end+':00+09:00':new Date(Date.parse(start_at)+1800000).toISOString();
  return {start_at,end_at,all_day:false,time_unspecified:false,start_only:!times.end};
}

export function workEntryData(type,{date,source,organized},old,reference) {
  const current=organized&&!organized.stale?organized:null;
  const title=current?.title.trim()||(old&&(!old.source_text||old.source_text===source)?old.title:'')||
    source.trim().split(/\r?\n/)[0].slice(0,200).trim();
  const item={title,source_text:source,...(organized?{organized}:{})};
  if(type==='tasks'){
    const previouslySet=old?.due_at!=null;
    return {...item,due_at:date||(!previouslySet&&explicitDeadline(source,reference))||null};
  }
  const times=explicitTimes(source);
  // Preserve the recorded duration on date edits and on edits to legacy prose.
  if(old?.start_at&&(old.source_text===source||!old.source_text&&!times)){
    const shift=(Date.parse(date)-Date.parse(local(old.start_at).slice(0,10)));
    return {...item,start_at:new Date(Date.parse(old.start_at)+shift).toISOString(),
      end_at:new Date(Date.parse(old.end_at)+shift).toISOString(),all_day:old.all_day,
      time_unspecified:old.time_unspecified===true,start_only:old.start_only===true};
  }
  return {...item,...eventWindow(date,times)};
}

export function legacyWorkSource(type,row) {
  return [row?.title,type==='events'?row?.notes:row?.reason].filter(Boolean).join('\n\n');
}

export function workText(row) {
  return [row.source_text?.slice(0,600),row.organized&&!row.organized.stale?row.organized.body.slice(0,600):''].filter(Boolean).join(' / ').replace(/\s*\r?\n\s*/g,' / ');
}
