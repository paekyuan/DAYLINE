export const services = Object.freeze({
  work: {name:'DAYLINE Work', description:'업무와 일상을 효율적으로 관리하세요.', home:'/work'},
  study: {name:'DAYLINE Study', description:'학습을 계획하고 목표를 향해 성장하세요.', home:'/study'},
});

export const workPages = ['dashboard','customers','consultations','schedule','visits','drafts','assistant','radar','settings'];
export const studyPages = [
  {path:'/study', label:'대시보드', icon:'dashboard'},
  {path:'/study/planner', label:'플래너', icon:'planner', detail:'과목, 시험 일정과 학습 계획을 한곳에서 관리해요.', release:'0.2'},
  {path:'/study/focus', label:'집중', icon:'focus', detail:'과목별로 집중한 시간을 기록해요.', release:'0.2'},
  {path:'/study/together', label:'스터디', icon:'together', detail:'친구와 그룹을 만들고 학습 목표를 함께 세워요.', release:'0.3'},
  {path:'/study/analytics', label:'분석', icon:'analytics', detail:'저장한 학습 기록으로 시간과 목표 달성률을 살펴봐요.', release:'0.4'},
];
export const studyMartin = {path:'/study/martin', label:'MARTIN', icon:'martin', detail:'학습 계획과 공부 습관을 살펴보는 Study 전용 어시스턴트예요.', release:'0.4'};
export const studySettings = {path:'/study/settings',label:'설정'};
export const studyRoutes = [...studyPages, studyMartin, studySettings];

export function serviceRoute(service, path) {
  if (service === 'work') {
    const match = /^\/work(?:#([a-z]+))?$/.exec(path);
    return match && (!match[1] || workPages.includes(match[1])) ? path : null;
  }
  if (service === 'study') return studyRoutes.some(page => page.path === path) ? path : null;
  return null;
}
