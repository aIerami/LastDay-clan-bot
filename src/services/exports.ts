import { all } from '../db';
import type { MemberRow } from '../types';
import { localParts } from '../time';
import { memberLabel } from './members';

const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // защита от формул в Excel
  return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const csv = (rows: unknown[][]) => '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n';

export async function membersCsv(db: D1Database): Promise<string> {
  const ms = await all<MemberRow>(db, 'SELECT * FROM members ORDER BY is_active DESC, lower(game_nick), lower(display_name)');
  return csv([['ID', 'Ник', 'Имя в Telegram', 'Username', 'Должность', 'День рождения', 'В клане с', 'Отпуск до', 'В чате'],
    ...ms.map(m => [m.user_id, m.game_nick, m.display_name, m.username, m.position, m.birthday ? m.birthday.slice(3) + '.' + m.birthday.slice(0, 2) : '', m.joined_on ?? '', m.vacation_until ?? '', m.is_active ? 'да' : 'нет'])]);
}

/** Явка: одна строка на пару «событие — участник» за период. */
export async function attendanceCsv(db: D1Database, tz: string, nowMs: number, days: number): Promise<string> {
  const since = Math.floor(nowMs / 1000) - days * 86400;
  const rows = await all<{ title: string; starts_at: number; user_id: number; attended: number; username: string; display_name: string; game_nick: string }>(db,
    `SELECT e.title, o.starts_at, x.user_id, COALESCE(a.attended, 0) AS attended, m.username, m.display_name, m.game_nick
     FROM expected x JOIN occurrences o ON o.id = x.occurrence_id JOIN events e ON e.id = o.event_id
     LEFT JOIN attendance a ON a.occurrence_id = o.id AND a.user_id = x.user_id
     LEFT JOIN members m ON m.user_id = x.user_id
     WHERE o.starts_at >= ? ORDER BY o.starts_at, m.game_nick`, since);
  return csv([['Дата', 'Время', 'Событие', 'Участник', 'Пришёл'],
    ...rows.map(r => { const lp = localParts(r.starts_at * 1000, tz); return [lp.date, lp.time, r.title, memberLabel(r as any), r.attended ? 'да' : 'нет']; })]);
}

/** Резервная копия ключевых данных в JSON. */
export async function backupJson(db: D1Database): Promise<string> {
  const tables = ['settings', 'members', 'notes', 'events', 'reminders', 'auto_going', 'announcements', 'goals'];
  const out: Record<string, unknown> = { exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = await all(db, `SELECT * FROM ${t}`);
  return JSON.stringify(out, null, 1);
}
