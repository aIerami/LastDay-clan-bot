import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = process.env.LOCAL_DB_PATH || path.join(process.cwd(), 'local-test', 'bot.db');

const sqlite = new Database(DB_PATH);
sqlite.pragma('journal_mode = WAL');

// ---------- schema helpers (то, что импортируется как sdk/db) ----------

export function integer(name) {
  const col = {
    type: 'integer',
    name,
    isPrimaryKey: false,
    hasDefault: false,
    defaultVal: null,
    primaryKey() { this.isPrimaryKey = true; return this; },
    default(v) { this.hasDefault = true; this.defaultVal = v; return this; },
  };
  return col;
}

export function text(name) {
  const col = {
    type: 'text',
    name,
    isPrimaryKey: false,
    hasDefault: false,
    defaultVal: null,
    primaryKey() { this.isPrimaryKey = true; return this; },
    default(v) { this.hasDefault = true; this.defaultVal = v; return this; },
  };
  return col;
}

export function table(name, columns) {
  return { __isTable: true, name, columns };
}

// ---------- ensure table ----------

function ensureTable(tableDef) {
  const cols = Object.entries(tableDef.columns).map(([name, def]) => {
    const sqlType = def.type === 'integer' ? 'INTEGER' : 'TEXT';
    let sql = `"${name}" ${sqlType}`;
    if (def.isPrimaryKey) sql += ' PRIMARY KEY AUTOINCREMENT';
    if (def.hasDefault) {
      const v = def.defaultVal;
      sql += ` DEFAULT ${typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : v}`;
    }
    return sql;
  }).join(', ');

  sqlite.exec(`CREATE TABLE IF NOT EXISTS "${tableDef.name}" (${cols})`);
}

// ---------- where builder ----------

function buildWhere(where) {
  const keys = Object.keys(where || {});
  if (keys.length === 0) return { sql: '', params: [] };
  const sql = 'WHERE ' + keys.map(k => `"${k}" = ?`).join(' AND ');
  const params = keys.map(k => where[k]);
  return { sql, params };
}

// ---------- db API ----------

export const db = {
  select(tableDef) {
    ensureTable(tableDef);
    const state = { where: {} };
    return {
      where(cond) { state.where = { ...state.where, ...cond }; return this; },
      all() {
        const { sql, params } = buildWhere(state.where);
        const stmt = sqlite.prepare(`SELECT * FROM "${tableDef.name}" ${sql}`);
        return stmt.all(...params);
      },
      first() {
        const { sql, params } = buildWhere(state.where);
        const stmt = sqlite.prepare(`SELECT * FROM "${tableDef.name}" ${sql} LIMIT 1`);
        return stmt.get(...params);
      },
    };
  },

  insert(tableDef, data) {
    ensureTable(tableDef);
    const keys = Object.keys(data);
    const placeholders = keys.map(() => '?').join(', ');
    const sql = `INSERT INTO "${tableDef.name}" (${keys.map(k => `"${k}"`).join(', ')}) VALUES (${placeholders})`;
    const stmt = sqlite.prepare(sql);
    const res = stmt.run(...keys.map(k => data[k]));
    return { id: res.lastInsertRowid, insertId: res.lastInsertRowid };
  },

  update(tableDef, patch) {
    ensureTable(tableDef);
    return {
      where(cond) {
        const keys = Object.keys(patch);
        const setSql = keys.map(k => `"${k}" = ?`).join(', ');
        const { sql: whereSql, params: whereParams } = buildWhere(cond);
        const sql = `UPDATE "${tableDef.name}" SET ${setSql} ${whereSql}`;
        const stmt = sqlite.prepare(sql);
        return stmt.run(...keys.map(k => patch[k]), ...whereParams);
      },
    };
  },

  delete(tableDef) {
    ensureTable(tableDef);
    return {
      where(cond) {
        const { sql, params } = buildWhere(cond);
        const stmt = sqlite.prepare(`DELETE FROM "${tableDef.name}" ${sql}`);
        return stmt.run(...params);
      },
    };
  },
};