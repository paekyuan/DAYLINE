export const groups=['일정 및 시간 관리','업무 및 생산성','고객 및 비즈니스','방문 및 외근','MARTIN Intelligence','라이프 및 개인화'];
export const columns={phone:2,tablet:5,desktop:5};
export const previousColumns={phone:2,tablet:3,desktop:5};
export const legacyColumns={phone:4,tablet:8,desktop:12};
export const maxWidgetRow=378;
export const retiredWidgets=['timeline','upcoming'];
export const summaryKinds={
 'customers':{label:'전체 고객',page:'customers'},
 'today-events':{label:'오늘 일정',page:'events'},
 'tasks':{label:'진행 중 업무',page:'tasks'},
 'messages':{label:'검토할 문자',page:'drafts'},
 'contact':{label:'후속 연락 필요',page:'customers'}
};
export const colors=['white','navy','blue','sage','lavender','sand'];

const definitions=[
 ['next-event','다음 일정','SML','가장 가까운 일정과 준비 정보','events'],
 ['today-events','오늘의 일정','SML','오늘 일정과 바로 등록','events'],
 ['week-events','주간 일정','ML','요일별 일정 분포와 주간 계획','events'],
 ['month','월간 캘린더','SML','한 달 일정과 날짜별 기록','events'],
 ['timeline','일정 타임라인','ML','시간순 일정과 하루 시간표','clock'],
 ['countdown','일정 디데이','SM','목표일까지 남은 날짜','target'],
 ['free-time','오늘의 빈 시간','SM','업무시간에서 일정이 없는 구간','clock'],
 ['world-clock','세계 시계','SML','선택한 도시의 현지 시각과 날짜','clock'],
 ['upcoming','다가오는 일정','ML','앞으로의 일정을 날짜별로 확인','events'],
 ['tasks','해야 할 업무','SML','미완료 업무를 확인하고 완료 처리','tasks'],
 ['deadlines','마감 임박 업무','SM','기한이 지났거나 마감이 임박한 업무','bell'],
 ['completion','업무 달성률','SML','선택한 기간 업무의 완료 비율','target'],
 ['productivity','주간 생산성','ML','완료 기록 기반의 주간 비교','pulse'],
 ['priority','우선순위 업무','ML','우선순위가 높은 미완료 업무','action'],
 ['note','빠른 메모','SML','계정에 자동 저장되는 메모','notebookPen'],
 ['create','빠른 등록','SM','일정, 업무, 고객, 상담 등록','plus'],
 ['goals','개인 목표','SML','목표와 진행률 관리','target'],
 ['habits','습관 트래커','SML','일별 실천과 주간·월간 현황','check'],
 ['activity','최근 활동','ML','실제 업무 기록의 최근 변경','pulse'],
 ['customers','전체 고객','SM','등록 고객과 최근에 추가한 고객','customers'],
 ['new-customers','신규 고객','SM','이번 달과 지난달 신규 고객','customers'],
 ['contact','연락 예정 고객','SML','고객별 연락 예정일','phone'],
 ['birthdays','고객 생일','SM','오늘과 다가오는 고객 생일','cake'],
 ['consultations','최근 상담','ML','최근 상담 날짜와 주요 내용','consultations'],
 ['renewals','계약 갱신','SML','만료일 및 갱신일 확인','bell'],
 ['growth','고객 증가 추이','ML','등록일 기반 월별 신규 고객 추이','pulse'],
 ['favorites','즐겨찾는 고객','SML','즐겨찾는 고객 상세 바로가기','customers'],
 ['contracts','계약 현황','SML','등록한 계약의 진행 상태','shieldCheck'],
 ['performance','월간 실적','ML','월 목표와 서명된 계약 실적','target'],
 ['places','주변 장소 검색','SML','카카오맵으로 장소와 주변 시설 검색','visits'],
 ['visit-rate','방문 달성률','SML','선택 날짜의 방문 완료 비율','target'],
 ['visit-map','방문 지도','ML','등록된 방문 장소와 상태별 마커','visits'],
 ['next-visit','다음 방문','SML','다음 방문 장소와 시간, 길찾기','visits'],
 ['visit-route','방문 동선','ML','방문지 순서와 조회된 자동차 경로','visits'],
 ['visits','오늘의 방문 목록','ML','시간순 방문 일정과 진행 상태','visits'],
 ['briefing','오늘의 브리핑','SML','실제 일정과 업무를 MARTIN으로 요약','briefings'],
 ['chat','MARTIN 빠른 대화','SML','MARTIN 실행과 최근 대화','assistant'],
 ['memory','MARTIN MEMORY','SML','분석에 사용한 고객별 기억 확인','book'],
 ['search','웹 검색','SML','MARTIN SEARCH로 실시간 검색','search'],
 ['radar','MARTIN RADAR','SML','MARTIN이 찾은 업무 신호','radar'],
 ['vision','이미지 인식','SM','MARTIN에서 사진을 첨부하거나 촬영','briefings'],
 ['messages','추천 메시지','ML','저장된 추천 문자 검토 및 수정','drafts'],
 ['recommend','AI 업무 추천','ML','근거가 있는 RADAR 후속 업무','briefings'],
 ['usage','AI 사용량','SM','일일 사용 비율과 초기화 시간','pulse'],
 ['ai-favorites','AI 즐겨찾기','SM','자주 쓰는 MARTIN 질문 실행','assistant'],
 ['weather','날씨','SML','선택한 지역의 관측 시각과 예보','pulse'],
 ['quote','오늘의 문장','SM','매일 바뀌는 문장 또는 나만의 문장','book'],
 ['links','즐겨찾는 링크','SML','업무 사이트 바로가기','action'],
 ['photo','사진 위젯','SML','저장한 사진과 표시 위치 설정','dashboard']
];
const settings={
 countdown:'target', 'free-time':'hours', 'world-clock':'cities', completion:'period', performance:'quota',
 goals:'goal',habits:'habit',note:'note', weather:'region',quote:'quote',links:'links',photo:'photo','ai-favorites':'favorites'
};
const external={places:'map','visit-map':'map','visit-route':'map',usage:'usage',chat:'history',search:'history',memory:'memory',weather:'weather',radar:'radar',recommend:'radar'};
// Map each previous presentation to a width suited to its content.
const profiles={
 'next-event':[1,2,3],'today-events':[1,3,5],'week-events':[3,4],month:[2,3,5],timeline:[3,5],
 upcoming:[3,5],tasks:[1,2,5],productivity:[3,4],priority:[2,5],activity:[3,5],
 customers:[1,5],consultations:[3,5],growth:[3,4],contracts:[1,3,5],performance:[2,4],
 places:[1,2,4],'visit-map':[3,4],'visit-route':[3,4],visits:[3,5],
 briefing:[1,2,4],chat:[1,3,4],radar:[1,2,4],messages:[2,4],recommend:[2,4],weather:[1,2,3,4]
};
// Heights follow each widget's supported width order.
const heights={
 'next-event':[2,2,3],'today-events':[1,2,3],'week-events':[2,3],month:[2,2,3],timeline:[2,4],
 countdown:[1,2],'free-time':[2,2],'world-clock':[1,2,2],upcoming:[2,3],
 tasks:[1,2,3],deadlines:[1,2],completion:[2,2,3],productivity:[2,2],priority:[2,3],
 note:[2,2,3],create:[1,1],goals:[1,2,2],habits:[1,2,2],activity:[2,3],
 customers:[1,3],'new-customers':[1,2],contact:[1,2,3],birthdays:[1,2],consultations:[2,3],
 renewals:[1,2,3],growth:[2,2],favorites:[1,2,3],contracts:[1,2,3],performance:[2,2],
 places:[1,2,3],'visit-rate':[1,2,3],'visit-map':[2,3],'next-visit':[1,2,3],'visit-route':[2,3],visits:[2,3],
 briefing:[2,2,4],chat:[1,2,3],memory:[1,2,3],search:[1,1,2],radar:[1,2,3],vision:[1,1],
 messages:[2,3],recommend:[2,3],usage:[2,2],'ai-favorites':[2,2],
 weather:[1,2,2,4],quote:[1,2],links:[1,2,3],photo:[1,2,3]
};
export const registry=Object.fromEntries(definitions.map(([id,name,allowed,description,icon],index)=>{
 const category=[9,19,29,35,45,49].findIndex(end=>index<end);
 const widths=profiles[id]||([...allowed].map(k=>({S:1,M:2,L:3})[k]));
 const tiers=id==='weather'?'SSML':allowed;
 const presentation=Object.fromEntries(widths.map((width,i)=>[width,tiers[i]]));
 const legacySizes=Object.fromEntries([...allowed].map((k,i)=>[k,widths[i+(id==='weather'?1:0)]]));
 const ordered=[...new Set(summaryKinds[id]?[1,...widths]:widths)];
 const heightByWidth=Object.fromEntries(widths.map((width,i)=>[width,heights[id][i]]));
 if(Object.hasOwn(heightByWidth,1)||summaryKinds[id])heightByWidth[1]=1;
 return [id,Object.freeze({id,name,description,icon,category,sizes:ordered,heights:heightByWidth,legacySizes,presentation,defaultSize:legacySizes.M??widths[0],
  color:'white',renderer:id,source:external[id]||'workspace',
  refresh:external[id]?'on-demand':'workspace-change',settings:settings[id]||null,actions:id,permission:'owner',
  empty:'표시할 기록이 없어요.',error:'데이터를 불러오지 못했어요.',loading:'불러오는 중…',version:1})];
}).filter(([id])=>!retiredWidgets.includes(id)));
export const legacyDefaults=['today-events','tasks','customers','contact','messages','week-events','consultations','create'];
export const regions={seoul:['서울',37.5665,126.978],goyang:['고양',37.6584,126.832],busan:['부산',35.1796,129.0756],incheon:['인천',37.4563,126.7052],daejeon:['대전',36.3504,127.3845],daegu:['대구',35.8714,128.6014],gwangju:['광주',35.1595,126.8526],jeju:['제주',33.4996,126.5312]};
export const cities={'Asia/Seoul':'서울','Asia/Tokyo':'도쿄','Asia/Singapore':'싱가포르','Australia/Sydney':'시드니','Europe/London':'런던','Europe/Paris':'파리','America/New_York':'뉴욕','America/Los_Angeles':'로스앤젤레스'};
export function emptyLayout(){
 const summary=Object.keys(summaryKinds).map(kind=>[kind,1]);
 const detail=[['today-events',3],['tasks',2],['customers',5],['week-events',3],['note',2]];
 return {version:3,widgets:[...summary,...detail].map(([kind,size],i)=>({
  id:'default-'+i,kind,color:i===1?'blue':'white',settings:{},
  sizes:Object.fromEntries(Object.keys(columns).map(device=>[device,size])),positions:{}
 }))};
}
