import {apply, initialState} from '/guest-shared/domain.js';
import {health} from './martin-privacy.js';

const newWorkspace = () => ({
  id: crypto.randomUUID(),
  version: 0,
  state: initialState(),
  widgets: {},
  scheduleMode: 'stack',
});
let database;
function connect() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('dayline-guest', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('work');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }).catch(error => {
    database = undefined;
    throw error;
  });
}

export async function guestWorkspace(update) {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('work', 'readwrite');
    const store = transaction.objectStore('work');
    const request = store.get('workspace');
    let result, failure;
    request.onsuccess = () => {
      try {
        const workspace = request.result ?? newWorkspace();
        result = update ? update(workspace) : workspace;
        if (update || !request.result) store.put(workspace, 'workspace');
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? new Error('이 브라우저에 기록을 저장할 수 없어요.'));
  });
}

const dataTypes = ['customers', 'consultations', 'events', 'tasks'];
const customerPrivateFields = ['phone', 'birth', 'gender', 'occupation', 'contracts', 'contacts', 'renewal_at'];
const hasValue = value => Array.isArray(value) ? value.length > 0 : Boolean(value);
const privateNumber = /(?:\d{6}[- ]?[1-8]\d{6}|01[016789][- .]?\d{3,4}[- .]?\d{4}|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i;
function privateText(row) {
  return ['name','notes','summary','next_action','requests','meeting_notes','title','source_text','reason']
    .some(field => typeof row?.[field] === 'string' && (health.test(row[field]) || privateNumber.test(row[field])));
}
function guestCommand(state, command) {
  const {op, type, data} = command;
  if (!['save', 'delete', 'settings', 'import'].includes(op) ||
      (['save', 'delete'].includes(op) && !dataTypes.includes(type))) {
    throw new Error('이 기능을 사용하려면 로그인해 주세요.');
  }
  const customers = type === 'customers' && op === 'save' ? [data] : op === 'import' ? data.customers ?? [] : [];
  if (customers.some(row => customerPrivateFields.some(field => hasValue(row[field])))) {
    throw new Error('연락처, 생년월일, 보험 계약 등 고객 개인정보를 저장하려면 로그인해 주세요.');
  }
  const records = op === 'import' ? dataTypes.flatMap(key => data[key] ?? []) : op === 'save' ? [data] : [];
  if (records.some(privateText)) throw new Error('건강정보나 연락처가 포함된 기록은 로그인 후 저장해 주세요.');
  if (op === 'import') {
    command = {op, data: Object.fromEntries(dataTypes.filter(key => Object.hasOwn(data, key)).map(key => [
      key, data[key].map(({analysis, organized, ...row}) => row),
    ]))};
  }
  return apply(state, command);
}

export async function guestRequest(path, options) {
  const url = new URL(path, location.origin);
  if (url.pathname === '/api/state' && !options.method) {
    const {state, version} = await guestWorkspace();
    return {state, version, aiEnabled: false};
  }
  if (url.pathname === '/api/action' && options.method === 'POST') {
    const {version, command} = JSON.parse(options.body);
    return guestWorkspace(workspace => {
      if (version !== workspace.version) throw new Error('다른 탭에서 기록이 변경됐어요. 새로고침 후 다시 시도해 주세요.');
      delete workspace.transferred;
      workspace.state = guestCommand(workspace.state, command);
      workspace.version++;
      return {state: workspace.state, version: workspace.version, aiEnabled: false};
    });
  }
  if (url.pathname === '/api/widgets') {
    const id = url.searchParams.get('id') ?? 'layout';
    if (id === 'weather-feed') {
      const response = await fetch(url, {credentials: 'omit'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '날씨를 불러오지 못했어요.');
      return data;
    }
    if (['memory', 'search-history', 'briefing'].includes(id)) throw new Error('로그인이 필요합니다.');
    if (!options.method) return (await guestWorkspace()).widgets[id] ?? {value: null, revision: 0};
    if (options.method === 'POST') {
      const {value, revision} = JSON.parse(options.body);
      return guestWorkspace(workspace => {
        if (revision !== (workspace.widgets[id]?.revision ?? 0)) throw new Error('다른 탭에서 위젯을 변경했어요.');
        delete workspace.transferred;
        return workspace.widgets[id] = {value, revision: revision + 1, modified: new Date().toISOString()};
      });
    }
  }
  throw new Error('이 기능을 사용하려면 로그인해 주세요.');
}

export function guestHasData(workspace) {
  return dataTypes.some(key => workspace.state[key].length) ||
    Object.keys(workspace.widgets).length > 0 || workspace.scheduleMode !== 'stack' ||
    JSON.stringify(workspace.state.settings) !== JSON.stringify(initialState().settings);
}
