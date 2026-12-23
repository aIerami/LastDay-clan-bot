import { makeDb } from './d1-sqlite';
import { TgError, type Tg, type SendOpts } from '../src/telegram';
import { upsertFromTg } from '../src/services/members';
import { saveEvent } from '../src/services/events';
import { setSetting } from '../src/db';
import { createHmac } from 'node:crypto';

export class FakeTg implements Tg {
  sent: { chatId: number; text: string; opts?: SendOpts; id: number }[] = [];
  edits: { chatId: number; id: number; text: string }[] = [];
  removed: { chatId: number; id: number }[] = [];
  docs: { chatId: number; filename: string; content: string }[] = [];
  failSend: ((chatId: number) => TgError | null) | null = null;
  private next = 100;
  async send(chatId: number, html: string, opts?: SendOpts) {
    const err = this.failSend?.(chatId); if (err) throw err;
    const id = this.next++; this.sent.push({ chatId, text: html, opts, id }); return id;
  }
  async edit(chatId: number, id: number, text: string) { this.edits.push({ chatId, id, text }); }
  async sendDocument(chatId: number, filename: string, content: string) { this.docs.push({ chatId, filename, content }); }
  async remove(chatId: number, id: number) { this.removed.push({ chatId, id }); }
}

export const CHAT = -1001;
export const ADMIN = 1;
export const TZ = 'Asia/Omsk';
/** 2026-12-21 (пн) в Омске = UTC+6 */
export const at = (hhmm: string, date = '2026-12-21') => Date.parse(`${date}T${hhmm}:00+06:00`);

export async function setup() {
  const db = makeDb();
  await setSetting(db, 'tz', TZ);
  await setSetting(db, 'clan_chat_id', String(CHAT));
  for (const [id, name] of [[1, 'Админ'], [2, 'Волк'], [3, 'Ржавый'], [4, 'Кактус'], [5, 'Лиса']] as const)
    await upsertFromTg(db, { id, first_name: name, username: 'u' + id });
  return { db, tg: new FakeTg() };
}

export const daily = (over: Record<string, unknown> = {}) => ({
  chat_id: CHAT, title: 'Ежедневная распродажа', text: 'Отметьтесь!', schedule_type: 'daily' as const, schedule_time: '19:00',
  reminders: [{ minutes_before: 60 }, { minutes_before: 10 }, { minutes_before: 0 }], ...over,
});
export const mkEvent = (db: D1Database, over: Record<string, unknown> = {}) => saveEvent(db, daily(over) as any);

/** Подпись initData так, как это делает Telegram. */
export function signInitData(token: string, user: object, authDate = Math.floor(Date.now() / 1000)): string {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: 'AAA', user: JSON.stringify(user) });
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}
