import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultMigrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrate(db, directory) {
  db.exec('CREATE TABLE IF NOT EXISTS _dayline_local_migrations(name TEXT PRIMARY KEY, digest TEXT NOT NULL)');
  const lookup = db.prepare('SELECT digest FROM _dayline_local_migrations WHERE name = ?');
  const record = db.prepare('INSERT INTO _dayline_local_migrations VALUES(?, ?)');
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(directory, name), 'utf8');
    const digest = createHash('sha256').update(sql).digest('hex');
    transaction(db, () => {
      const prior = lookup.get(name);
      if (prior) {
        if (prior.digest !== digest) throw new Error('이미 적용된 마이그레이션 파일이 변경되었습니다.');
        return;
      }
      db.exec(sql);
      record.run(name, digest);
    });
  }
}

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) { return new Statement(this.db, this.sql, params); }
  async first(column) {
    const row = this.db.prepare(this.sql).get(...this.params);
    return column === undefined ? row ?? null : row?.[column] ?? null;
  }
  execute() {
    const statement = this.db.prepare(this.sql);
    // RETURNING, PRAGMA, SELECT, and CTE queries can all yield rows.
    if (statement.columns().length) {
      return { success: true, results: statement.all(...this.params), meta: {} };
    }
    const result = statement.run(...this.params);
    return { success: true, results: [], meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
  async all() { return this.execute(); }
  async run() { return this.execute(); }
}

export function openDatabase(path, migrations = defaultMigrations) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    migrate(db, migrations);
    return {
      prepare: sql => new Statement(db, sql),
      async batch(statements) {
        return transaction(db, () => statements.map(statement => {
          if (!(statement instanceof Statement) || statement.db !== db) throw new Error('다른 데이터베이스의 쿼리입니다.');
          return statement.execute();
        }));
      },
      close: () => db.close()
    };
  } catch (err) {
    db.close();
    throw err;
  }
}
