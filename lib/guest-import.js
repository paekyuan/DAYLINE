import {apply,initialState} from './domain.js';
import {keyFor,persist,seal} from './store.js';
import {ensureWidgetStorage,widgetValue} from './widgets.js';

const types = ['customers', 'events', 'consultations', 'tasks'];
const invalid = () => Object.assign(new Error('이전할 게스트 기록 형식을 확인해 주세요.'), {status:400});

export async function importGuest(env, owner, desk, input, now) {
  if (!input?.state || !input.widgets || !/^[a-f0-9-]{36}$/.test(input.id) ||
      !Number.isSafeInteger(input.version) || input.version < 0) throw invalid();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS guest_imports (owner TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(owner,digest))').run();
  const snapshot = JSON.stringify([input.id,input.state,input.widgets,input.scheduleMode]);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshot));
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
  if (await env.DB.prepare('SELECT 1 FROM guest_imports WHERE owner=? AND digest=?').bind(owner,digest).first()) return desk;
  const data = {};
  const defaults = initialState().settings;
  data.settings = Object.fromEntries(Object.entries(defaults)
    .filter(([key, value]) => key !== 'ai_consent' && Object.hasOwn(input.state.settings ?? {}, key) &&
      JSON.stringify(desk.state.settings[key] ?? value) === JSON.stringify(value))
    .map(([key]) => [key, input.state.settings[key]]));
  for (const type of types) {
    const existing = new Set(desk.state[type].map(row => row.id));
    if (!Array.isArray(input.state[type]) || input.state[type].some(row => typeof row?.id !== 'string')) throw invalid();
    data[type] = input.state[type].filter(row => !existing.has(row.id)).map(({analysis, organized, ...row}) => row);
  }
  let state;
  try { state = apply(desk.state, {op:'import', data}, now); }
  catch (error) { throw Object.assign(error, {status:400}); }
  if (new TextEncoder().encode(JSON.stringify(state)).length > 8000000) throw invalid();

  await ensureWidgetStorage(env.DB);
  const statements = [env.DB.prepare('INSERT INTO guest_imports(owner,digest) VALUES(?,?)').bind(owner,digest)];
  const oldLayout = await env.DB.prepare("SELECT 1 FROM widget_resources WHERE owner=? AND id IN ('layout','layout-v2','layout-v3') LIMIT 1").bind(owner).first();

  const key = await keyFor(env.DAYLINE_DATA_KEY);
  for (const [id, entry] of Object.entries(input.widgets)) {
    if (['briefing', 'ai-favorites'].includes(id) || oldLayout && /^layout(?:-v[23])?$/.test(id)) continue;
    const value = widgetValue(id, entry?.value);
    const payload = await seal(key, owner, 'widget', id, value);
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO widget_resources(owner,id,payload,revision,modified) VALUES(?,?,?,1,?)')
      .bind(owner, id, payload, now.toISOString()));
  }
  const version = await persist(env, owner, desk, state, now, statements);
  return {state, version};
}
