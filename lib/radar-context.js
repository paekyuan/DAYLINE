// Extract only explicitly recorded work requests. The generated phrases never
// copy customer text, so this path also works without external AI permission.
const requests=[
  {subject:'보험료 절감',match:/(?:보험료|월\s*납입금).{0,18}(?:절감|인하|줄이|줄여|낮추|낮춰)/u,title:'보험료 절감 방안 검토',task:'보험료를 낮출 수 있는 설계 대안 비교'},
  {subject:'보장 유지',match:/(?:기존\s*)?보장.{0,10}유지/u,title:'기존 보장 유지 조건 확인',task:'기존 보장을 유지하는 설계안 확인'},
  {subject:'보장 비교',match:/(?:보장|특약).{0,12}비교/u,title:'보장 비교 요청',task:'보장과 특약 조건을 비교해 안내'},
  {subject:'견적 안내',match:/(?:견적|설계안).{0,12}(?:비교|발송|전달|보내|요청)/u,title:'견적 안내 요청',task:'요청한 견적 또는 설계안 준비'},
  {subject:'후속 연락',match:/(?:다시|추후|후속)\s*(?:전화|연락)|(?:전화|연락)\s*(?:요청|부탁)/u,title:'후속 연락 요청',task:'고객에게 후속 연락해 요청 사항 확인'}
];

export function radarWorkRequests(note){
  const explicit=note.requests||'';
  const other=[note.summary,note.next_action,note.meeting_notes].filter(Boolean).join('\n');
  const clauses=other.split(/[.!?。\n;]+/u).filter(text=>/요청|부탁|원함|원하|싶어|해\s*달|해\s*줘/u.test(text));
  return requests.filter(({match})=>[explicit,...clauses].some(text=>
    !/요청\s*(?:없|하지|취소)|이미\s*완료|원하지|필요\s*없|하지\s*말/u.test(text)&&match.test(text)));
}

export function radarLocalFindings(records,day,work){
  return records.flatMap((row,index)=>{
    const refs=['R'+(index+1)];
    if(row.kind==='tasks'&&row.fields.status==='pending'&&row.fields.due_at&&row.fields.due_at<day)
      return [{refs,category:'기한 초과',priority:'high',title:'기한이 지난 미완료 업무',issue:row.fields.due_at+' 마감 업무의 완료 여부를 확인하세요.',task:'기한이 지난 업무 확인',due:null}];
    const matches=row.kind==='consultations'?work.get(row.id):null;
    if(!matches?.length)return [];
    return [{refs,category:'고객 요청',priority:'medium',title:matches[0].title,
      issue:matches.map(item=>item.subject).join(' · ')+' 요청을 확인하세요.',
      task:matches.map(item=>item.task).join(' · '),due:null}];
  });
}
