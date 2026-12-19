import {error,platformApi} from './platform.js';

import {validStyle} from '../ui/appearance-model.js';

const themes = new Set(['light', 'dark', 'system']);
const stores = new WeakMap();

function themeStorage(db) {
  if (!stores.has(db)) {
    stores.set(db, db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS dayline_account_themes (
      owner TEXT PRIMARY KEY NOT NULL,
      theme TEXT NOT NULL CHECK (theme IN ('light','dark','system'))
    )`),db.prepare(`CREATE TABLE IF NOT EXISTS dayline_work_appearance (
      owner TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL
    )`)]).catch(cause => {
      stores.delete(db);
      throw cause;
    }));
  }
  return stores.get(db);
}

async function readTheme(db, owner) {
  await themeStorage(db);
  const row = await db.prepare(`SELECT
    (SELECT theme FROM dayline_account_themes WHERE owner=?) AS theme,
    (SELECT payload FROM dayline_work_appearance WHERE owner=?) AS payload`).bind(owner,owner).first();
  const result = {theme:themes.has(row.theme) ? row.theme : 'system'};
  if (row.payload) {
    const style = JSON.parse(row.payload);
    if (validStyle(style)) result.style = style;
  }
  return result;
}

export async function accountThemeAttribute(db, owner) {
  if (!owner) return '';
  let settings = {theme:'system'};
  try {
    settings = await readTheme(db, owner);
  } catch {
    console.warn('DAYLINE account theme read failed');
  }
  return ' data-account-theme="'+settings.theme+'"' + (settings.style ?
    ' data-account-style="'+encodeURIComponent(JSON.stringify(settings.style))+'"' : '');
}

export function accountThemeApi(request, env, owner) {
  return platformApi(request, env, owner, null, async body => {
    if (!body) return readTheme(env.DB, owner);
    if ('style' in body) {
      if (!validStyle(body.style)) throw error('외관 설정을 확인해 주세요.');
      await themeStorage(env.DB);
      await env.DB.prepare(`INSERT INTO dayline_work_appearance (owner,payload) VALUES (?,?)
        ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload`).bind(owner,JSON.stringify(body.style)).run();
      return {style:body.style};
    }
    if (!themes.has(body.theme)) throw error('화면 스타일을 확인해 주세요.');
    await themeStorage(env.DB);
    await env.DB.prepare(`INSERT INTO dayline_account_themes (owner,theme) VALUES (?,?)
      ON CONFLICT(owner) DO UPDATE SET theme=excluded.theme`).bind(owner, body.theme).run();
    return {theme:body.theme};
  }, {maxBytes:256});
}
