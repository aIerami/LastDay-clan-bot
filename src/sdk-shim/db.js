let D1 = null;

export function setD1Database(db) {
  D1 = db;
}

export function integer(name) {
  return {
    type: 'integer', name, isPrimaryKey: false, hasDefault: false, defaultVal: null,
    primaryKey() { this.isPrimaryKey = true; return this; },
    default(v) { this.hasDefault = true; this.defaultVal = v; return this; },
  };
}

export function text(name) {
  return {
    type: 'text', name, isPrimaryKey: false, hasDefault: false, defaultVal: null,
    primaryKey() { this.isPrimaryKey = true; return this; },
    default(v) { this.hasDefault = true; this.defaultVal = v; return this; },
  };
}

export function table(name, columns) {
  return { __isTable: true, name, columns };
}

function buildWhere(where) {
  const keys = Object.keys(where || {});
  if (keys.length === 0) return { sql: '', params: [] };
  return {
    sql: 'WHERE ' + keys.map(k => `"${k}" = ?`).join(' AND '),
    params: keys.map(k => where[k]),
  };
}

export const db = {
  select(tableDef) {
    const state = { where: {} };
    return {
      where(cond) { state.where = { ...state.where, ...cond }; return this; },
      async all() {
        const { sql, params } = buildWhere(state.where);
        const res = await D1.prepare(`SELECT * FROM "${tableDef.name}" ${sql}`)
          .bind(...params).all();
        return res.results || [];
      },
      async first() {
        const { sql, params } = buildWhere(state.where);
        return await D1.prepare(`SELECT * FROM "${tableDef.name}" ${sql} LIMIT 1`)
          .bind(...params).first();
      },
    };
  },

  insert(tableDef, data) {
    const keys = Object.keys(data);
    const placeholders = keys.map(() => '?').join(', ');
    const sql = `INSERT INTO "${tableDef.name}" (${keys.map(k => `"${k}"`).join(', ')}) VALUES (${placeholders})`;
    return D1.prepare(sql).bind(...keys.map(k => data[k])).run().then(res => {
      const id = res.meta?.last_row_id ?? res.meta?.lastRowId ?? null;
      return { id, insertId: id };
    });
  },

  update(tableDef, patch) {
    return {
      async where(cond) {
        const keys = Object.keys(patch);
        const setSql = keys.map(k => `"${k}" = ?`).join(', ');
        const { sql: whereSql, params: whereParams } = buildWhere(cond);
        const sql = `UPDATE "${tableDef.name}" SET ${setSql} ${whereSql}`;
        return D1.prepare(sql).bind(...keys.map(k => patch[k]), ...whereParams).run();
      },
    };
  },

  delete(tableDef) {
    return {
      async where(cond) {
        const { sql, params } = buildWhere(cond);
        return D1.prepare(`DELETE FROM "${tableDef.name}" ${sql}`).bind(...params).run();
      },
    };
  },
};