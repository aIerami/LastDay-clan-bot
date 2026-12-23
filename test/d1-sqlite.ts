// Мини-эмулятор D1 поверх node:sqlite — для тестов без сети.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// vite не знает про node:sqlite, поэтому подключаем через require
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
type DatabaseSync = import('node:sqlite').DatabaseSync;

class Stmt {
  private params: unknown[] = [];
  constructor(private db: DatabaseSync, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this; }
  async all<T>() { return { results: this.db.prepare(this.sql).all(...(this.params as any[])) as T[], success: true, meta: {} }; }
  async first<T>() { return (this.db.prepare(this.sql).get(...(this.params as any[])) as T) ?? null; }
  async run() {
    const r = this.db.prepare(this.sql).run(...(this.params as any[]));
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function makeDb(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  const dir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'migrations');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (f.startsWith('0001')) continue; // схема прототипа не нужна
    sqlite.exec(readFileSync(join(dir, f), 'utf8'));
  }
  return { prepare: (sql: string) => new Stmt(sqlite, sql) } as unknown as D1Database;
}
