// Тонкие помощники над D1.
export async function all<T = Record<string, unknown>>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const res = await db.prepare(sql).bind(...params).all<T>();
  return res.results ?? [];
}

export async function first<T = Record<string, unknown>>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> {
  return (await db.prepare(sql).bind(...params).first<T>()) ?? null;
}

export async function run(db: D1Database, sql: string, ...params: unknown[]): Promise<{ changes: number; lastId: number }> {
  const res = await db.prepare(sql).bind(...params).run();
  return { changes: res.meta?.changes ?? 0, lastId: res.meta?.last_row_id ?? 0 };
}

export async function getSetting(db: D1Database, key: string, fallback = ''): Promise<string> {
  const row = await first<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await run(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

export const DEFAULT_TZ = 'Asia/Omsk'; // UTC+6, как в прототипе; меняется в настройках
export const nowSec = (ms = Date.now()) => Math.floor(ms / 1000);
