import {studyMartin} from './study-martin.js';
import {planningApi,studyDraft} from './study-planning.js';
import {colors} from '../ui/widget-registry-grid.js';
import {widgetWeather} from './widgets.js';
import {accountProfilePacket} from './profile-api.js';
import {usageSummary} from './ai-usage.js';
import {keyFor,open,seal} from './store.js';
import {cloudflareAIAvailable} from './services.js';
import {error,platformApi} from './platform.js';
import {columns,maxWidgetRow,registry,studyGrid,defaultStudyWidgets} from '../ui/study-widgets.js';

const kind = 'study-settings';
const id = 'foundation';
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const defaults = () => ({welcomeDismissed:false, widgets:defaultStudyWidgets()});

// Deliberately supplies no Work tools, record readers, chat storage or provider.
export const studyMartinContext = Object.freeze({
  service:'study', available:false, historyScope:'martin-study', tools:Object.freeze([]),
});

function deviceValues(values, accept) {
  if (!record(values) || Object.keys(values).some(key => !Object.hasOwn(columns,key))) throw error('위젯 설정을 확인해 주세요.');
  return Object.fromEntries(Object.entries(values).map(([device,value]) => [device,accept(device,value)]));
}

export function validateStudySettings(value) {
  if (!record(value) || typeof value.welcomeDismissed !== 'boolean' || !Array.isArray(value.widgets) ||
      value.widgets.length > Object.keys(registry).length) throw error('Study 설정을 확인해 주세요.');
  const ids = new Set();
  const widgets = value.widgets.map(widget => {
    if (!record(widget) || widget.id !== widget.kind || !Object.hasOwn(registry,widget.kind) || ids.has(widget.id)) {
      throw error('Study 위젯을 확인해 주세요.');
    }
    ids.add(widget.id);
    const sizes = deviceValues(widget.sizes, (_,size) => {
      if (!registry[widget.kind].sizes.includes(size)) throw error('위젯 크기를 확인해 주세요.');
      return size;
    });
    const positions = deviceValues(widget.positions, (device,position) => {
      const {w} = studyGrid.widgetDimensions(widget.kind,sizes[device] ?? registry[widget.kind].defaultSize,device);
      if (!record(position) || !Number.isInteger(position.x) || !Number.isInteger(position.y) ||
          position.x < 0 || position.x + w > columns[device] || position.y < 0 || position.y > maxWidgetRow) {
        throw error('위젯 위치를 확인해 주세요.');
      }
      return {x:position.x,y:position.y};
    });
    if (widget.color != null && !colors.includes(widget.color)) throw error('위젯 색상을 확인해 주세요.');
    return {id:widget.id,kind:widget.kind,sizes,positions,...(widget.color?{color:widget.color}:{})};
  });
  return {welcomeDismissed:value.welcomeDismissed,widgets};
}

async function settings(env,owner,body) {
  const db = env.DB;
  if (!body) {
    const row = await db.prepare('SELECT payload,revision FROM dayline_study_settings WHERE owner=?').bind(owner).first();
    return row ? {value:await open(await keyFor(env.DAYLINE_DATA_KEY),owner,{...row,kind,id}), revision:row.revision}
      : {value:defaults(), revision:0};
  }
  const {revision} = body;
  if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
    throw error('Study 설정 버전을 확인해 주세요.');
  }
  const value = validateStudySettings(body.value);
  const payload = await seal(await keyFor(env.DAYLINE_DATA_KEY),owner,kind,id,value);
  const row = await db.prepare(`INSERT INTO dayline_study_settings(owner,payload,revision)
    SELECT ?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM dayline_study_settings WHERE owner=? AND revision=?)
    ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload,revision=excluded.revision
    WHERE dayline_study_settings.revision=? RETURNING revision`)
    .bind(owner,payload,revision+1,revision,owner,revision,revision).first();
  if (!row) throw error('다른 화면에서 Study 설정을 변경했어요. 최신 설정을 확인해 주세요.',409);
  return {value,revision:row.revision};
}

export function studyApi(request,env,owner) {
  const {pathname} = new URL(request.url);
  return platformApi(request,env,owner,'study',body => {
    if (pathname === '/api/study/profile') {
      if (body && !['profile','character'].includes(body.section)) throw error('공통 프로필 영역을 확인해 주세요.',403);
      return accountProfilePacket(env,owner,body,new Date(),true);
    }
    if (pathname === '/api/study/account-usage' && !body) return usageSummary(env,owner,new Date());
    if (pathname === '/api/study/weather' && !body) return widgetWeather(env,'seoul',new Date(),fetch);
    if (pathname === '/api/study/chat') return studyMartin(env,owner,body,new URL(request.url).searchParams);
    if (pathname === '/api/study/planning') return planningApi(env,owner,body);
    if (pathname === '/api/study/draft' && body) return studyDraft(env,owner,body);
    if (pathname === '/api/study/settings') return settings(env,owner,body);
    if (pathname === '/api/study/martin' && !body) return {...studyMartinContext,available:cloudflareAIAvailable(env)};
    throw error('Study에서 지원하지 않는 요청이에요.',404);
  },{maxBytes:pathname==='/api/study/draft'?650000:pathname==='/api/study/planning'?65536:8192});
}
