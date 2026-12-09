import {keyFor,seal,open} from './store.js';

/**
 * Opens the SQL and encryption helpers for one Work or QA chat workspace.
 * @param {D1Database} db
 * @param {string} dataKey
 * @param {string} owner
 */
export async function openChatStore(db,dataKey,owner) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS chat_sessions (
      owner TEXT NOT NULL, id TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
      title TEXT, archived INTEGER NOT NULL DEFAULT 0, customer TEXT, revision INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(owner,id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS chat_turns (
      owner TEXT NOT NULL, session_id TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL,
      payload TEXT NOT NULL, reply TEXT, lease TEXT, lease_until TEXT,
      PRIMARY KEY(owner,session_id,id), UNIQUE(owner,session_id,seq),
      FOREIGN KEY(owner,session_id) REFERENCES chat_sessions(owner,id) ON DELETE CASCADE)`)
  ]);
  const sql = (query,...args) => db.prepare(query).bind(...args);
  const key = await keyFor(dataKey);
  const kind = (session,type) => 'chat:'+session+':'+type;
  const encrypt = (session,type,id,value) => seal(key,owner,kind(session,type),id,value);
  const decrypt = (session,type,id,payload) => open(key,owner,{id,kind:kind(session,type),payload});
  return {sql,encrypt,decrypt};
}
