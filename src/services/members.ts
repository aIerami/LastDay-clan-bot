import { all, first, run, nowSec } from '../db';
import type { MemberRow } from '../types';
import { esc } from '../telegram';
import { isDate, parseBirthday } from '../time';

export interface TgUser { id: number; username?: string; first_name?: string; last_name?: string; is_bot?: boolean }

export async function upsertFromTg(db: D1Database, u: TgUser): Promise<void> {
  if (u.is_bot) return;
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
  // в оживлённом чате не пишем в БД на каждое сообщение: только если что-то изменилось
  const cur = await first<MemberRow>(db, 'SELECT * FROM members WHERE user_id = ?', u.id);
  if (cur && cur.is_active && cur.username === (u.username ?? '') && cur.display_name === name) return;
  const now = nowSec();
  await run(db,
    `INSERT INTO members (user_id, username, display_name, joined_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, display_name = excluded.display_name, is_active = 1, updated_at = excluded.updated_at`,
    u.id, u.username ?? '', name, now, now);
}

export const getMember = (db: D1Database, id: number) => first<MemberRow>(db, 'SELECT * FROM members WHERE user_id = ?', id);
export const listMembers = (db: D1Database, activeOnly = true) =>
  all<MemberRow>(db, `SELECT * FROM members ${activeOnly ? 'WHERE is_active = 1' : ''} ORDER BY lower(CASE WHEN game_nick != '' THEN game_nick ELSE display_name END)`);

/** Как называть человека: игровой ник → имя в Telegram → @username → id. */
export function memberLabel(m: Pick<MemberRow, 'user_id' | 'game_nick' | 'display_name' | 'username'>): string {
  return m.game_nick || m.display_name || (m.username ? '@' + m.username : String(m.user_id));
}
export const mention = (m: MemberRow) => `<a href="tg://user?id=${m.user_id}">${esc(memberLabel(m))}</a>`;

export function onVacation(m: Pick<MemberRow, 'vacation_until'>, today: string): boolean {
  return !!m.vacation_until && m.vacation_until >= today;
}

/** Профиль меняет только админ: ник и должность. */
export async function setProfile(db: D1Database, userId: number, p: { game_nick?: string; position?: string; is_active?: boolean; joined_on?: string | null }): Promise<void> {
  const sets: string[] = []; const vals: unknown[] = [];
  if (p.game_nick !== undefined) { sets.push('game_nick = ?'); vals.push(p.game_nick.trim().slice(0, 40)); }
  if (p.position !== undefined) { sets.push('position = ?'); vals.push(p.position.trim().slice(0, 40)); }
  if (p.joined_on !== undefined) { if (p.joined_on !== null && !isDate(p.joined_on)) throw new Error('BAD_DATE'); sets.push('joined_on = ?'); vals.push(p.joined_on); }
  if (p.is_active !== undefined) { sets.push('is_active = ?'); vals.push(p.is_active ? 1 : 0); }
  if (!sets.length) return;
  sets.push('updated_at = ?'); vals.push(nowSec());
  await run(db, `UPDATE members SET ${sets.join(', ')} WHERE user_id = ?`, ...vals, userId);
}

/** День рождения может задать и сам игрок, и админ. birthday: 'ДД.ММ' или пусто (сбросить). */
export async function setBirthday(db: D1Database, userId: number, birthday: string | null, isPublic: boolean): Promise<void> {
  let mmdd: string | null = null;
  if (birthday && birthday.trim()) {
    mmdd = parseBirthday(birthday);
    if (!mmdd) throw new Error('BAD_BIRTHDAY');
  }
  await run(db, 'UPDATE members SET birthday = ?, birthday_public = ?, updated_at = ? WHERE user_id = ?', mmdd, mmdd && isPublic ? 1 : 0, nowSec(), userId);
}

export async function setVacation(db: D1Database, userId: number, until: string | null): Promise<void> {
  if (until !== null && !isDate(until)) throw new Error('BAD_DATE');
  await run(db, 'UPDATE members SET vacation_until = ?, updated_at = ? WHERE user_id = ?', until, nowSec(), userId);
}

export async function setDmReminders(db: D1Database, userId: number, on: boolean): Promise<void> {
  await run(db, 'UPDATE members SET dm_reminders = ?, updated_at = ? WHERE user_id = ?', on ? 1 : 0, nowSec(), userId);
}

export async function markDmOpen(db: D1Database, userId: number): Promise<void> {
  await run(db, 'UPDATE members SET dm_open = 1 WHERE user_id = ?', userId);
}

export const listNotes = (db: D1Database, userId: number) =>
  all<{ id: number; kind: string; text: string; created_at: number }>(db, 'SELECT id, kind, text, created_at FROM notes WHERE user_id = ? ORDER BY id DESC', userId);
export async function addNote(db: D1Database, userId: number, kind: 'note' | 'warning', text: string) {
  const t = text.trim().slice(0, 500);
  if (!t) throw new Error('INVALID_INPUT');
  return run(db, 'INSERT INTO notes (user_id, kind, text, created_at) VALUES (?, ?, ?, ?)', userId, kind, t, nowSec());
}
export const deleteNote = (db: D1Database, id: number) => run(db, 'DELETE FROM notes WHERE id = ?', id);
