import {colors} from './widget-registry-grid.js?v=widget-refinement';
import {createWidgetGrid} from './widget-grid-core.js?v=1';

export const columns = {phone:2, tablet:4, desktop:6};
export const maxWidgetRow = 10;
export const registry = {
  clock: {id:'clock', name:'현재 시간', icon:'clock', category:0, color:'white', settings:null, presentation:{1:'S',2:'M'}, description:'기기의 현지 시각', sizes:[1,2], defaultSize:2, heights:{1:1,2:1}},
};
const widgets=[
 ['study-today','오늘의 순공 시간','clock'],['study-plan','오늘의 플래너','events'],['study-daily','일일 학습 목표','target'],
 ['study-exam','시험 D-Day','events'],['study-streak','연속 학습 기록','pulse'],['study-week','주간 학습 시간','pulse'],
 ['study-subjects','과목별 학습 비율','customers'],['study-active','현재 집중 세션','clock'],['study-now','다음 학습 추천','assistant'],
 ['study-carry','이어서 공부하기','book'],['study-insight','MARTIN Insight','assistant'],['study-recovery','미완료 계획 복구','refresh'],
 ['study-pace','장기 학습 목표','target'],['study-calendar','학습 캘린더','events'],['study-quote','오늘의 명언','book'],
 ['study-weather','날씨','phone'],['study-rate','학습 목표 달성률','target'],
];
for(const [id,name,icon] of widgets)registry[id]={id,name,icon,category:0,color:'white',settings:null,
  presentation:{1:'S',2:'M'},description:name,sizes:[1,2],defaultSize:1,heights:{1:1,2:1}};

export const studyGrid = createWidgetGrid({columns,registry,maxWidgetRow});

export function newStudyWidget(kind) {
  return {id:kind, kind, sizes:{}, positions:{}};
}

export const defaultStudyWidgets=()=>['study-today','study-now','study-plan','study-daily','study-pace','study-exam','study-week'].map(newStudyWidget);

export const studyCatalog = {columns,registry,colors,groups:['학습 위젯'],summaryKinds:{},emptyLayout:()=>({widgets:[]})};
export const studyLayout = {...studyGrid,migrateLayout:value=>value?{widgets:value.widgets.map(widget=>({...widget,color:widget.color??'white'}))}:studyCatalog.emptyLayout()};
