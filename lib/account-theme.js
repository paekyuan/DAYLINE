import {error,platformApi} from './platform.js';

const themes = new Set(['light', 'dark', 'system']);
const stores = new WeakMap();

function themeStorage(db) {
  if (!stores.has(db)) {
    stores.set(db, db.prepare(`CREATE TABLE IF NOT EXISTS dayline_account_themes (
      owner TEXT PRIMARY KEY NOT NULL,
      theme TEXT NOT NULL CHECK (theme IN ('light','dark','system'))
    )`).run().catch(cause => {
      stores.delete(db);
      throw cause;
    }));
  }
  return stores.get(db);
}

async function readTheme(db, owner) {
  await themeStorage(db);
  const value = await db.prepare('SELECT theme FROM dayline_account_themes WHERE owner=?').bind(owner).first('theme');
  return themes.has(value) ? value : 'system';
}

export async function accountThemeAttribute(db, owner) {
  if (!owner) return '';
  let theme = 'system';
  try {
    theme = await readTheme(db, owner);
  } catch {
    console.warn('DAYLINE account theme read failed');
  }
  return ' data-account-theme="'+theme+'"';
}

export function accountThemeApi(request, env, owner) {
  return platformApi(request, env, owner, null, async body => {
    if (!body) return {theme:await readTheme(env.DB, owner)};
    if (!themes.has(body.theme)) throw error('화면 스타일을 확인해 주세요.');
    await themeStorage(env.DB);
    await env.DB.prepare(`INSERT INTO dayline_account_themes (owner,theme) VALUES (?,?)
      ON CONFLICT(owner) DO UPDATE SET theme=excluded.theme`).bind(owner, body.theme).run();
    return {theme:body.theme};
  }, {maxBytes:256});
}
