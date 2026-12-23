import { all, first, run, nowSec } from '../db';
import type { EventRow, MemberRow, OccurrenceRow, ReminderRow } from '../types';
import { addDays, dateLabel, humanDuration, localParts, localToUtcMs } from '../time';
import { matchesSchedule } from '../schedule';
import { esc, TgError, type Tg } from '../telegram';
import { memberLabel, onVacation, mention } from './members';

export const CHECKIN_BEFORE = 15 * 60;   // отметка открывается за 15 минут до начала
export const CHECKIN_AFTER = 2 * 3600;   // и закрывается через 2 часа после начала

export const getOccurrence = (db: D1Database, id: number) => first<OccurrenceRow>(db, 'SELECT * FROM occurrences WHERE id = ?', id);

/** Создаёт записи о ближайших вхождениях событий (вчера … послезавтра по местному времени). */
export async function ensureOccurrences(db: D1Database, tz: string, nowMs: number): Promise<void> {
  const today = localParts(nowMs, tz).date;
  const events = await all<EventRow>(db, 'SELECT * FROM events WHERE enabled = 1');
  for (const ev of events) {
    for (let d = addDays(today, -1); d <= addDays(today, 2); d = addDays(d, 1)) {
      if (!matchesSchedule(ev, d)) continue;
      const startsAt = Math.floor(localToUtcMs(d, ev.schedule_time, tz) / 1000);
      if (startsAt + CHECKIN_AFTER <= Math.floor(nowMs / 1000)) continue; // событие уже закончилось — задним числом не создаём
      await run(db, 'INSERT OR IGNORE INTO occurrences (event_id, date, starts_at) VALUES (?, ?, ?)', ev.id, d, startsAt);
    }
  }
}

/** Вхождение по событию и дате; создаёт, если ещё нет (для «Отправить сейчас»). */
export async function occurrenceFor(db: D1Database, ev: EventRow, date: string, tz: string): Promise<OccurrenceRow> {
  const startsAt = Math.floor(localToUtcMs(date, ev.schedule_time, tz) / 1000);
  await run(db, 'INSERT OR IGNORE INTO occurrences (event_id, date, starts_at) VALUES (?, ?, ?)', ev.id, date, startsAt);
  return (await first<OccurrenceRow>(db, 'SELECT * FROM occurrences WHERE event_id = ? AND date = ?', ev.id, date))!;
}

// ---------- RSVP ----------

export async function setRsvp(db: D1Database, occId: number, userId: number, status: 'going' | 'not_going'): Promise<void> {
  await run(db,
    `INSERT INTO rsvp (occurrence_id, user_id, status, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(occurrence_id, user_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
    occId, userId, status, nowSec());
}

export async function setAlways(db: D1Database, eventId: number, userId: number, on: boolean): Promise<void> {
  if (on) await run(db, 'INSERT OR IGNORE INTO auto_going (event_id, user_id) VALUES (?, ?)', eventId, userId);
  else await run(db, 'DELETE FROM auto_going WHERE event_id = ? AND user_id = ?', eventId, userId);
}

export interface RsvpState {
  going: MemberRow[]; notGoing: MemberRow[]; silent: MemberRow[]; present: MemberRow[];
  vote: Map<number, 'going' | 'not_going'>;
}

export async function rsvpState(db: D1Database, occ: OccurrenceRow): Promise<RsvpState> {
  const members = await all<MemberRow>(db, 'SELECT * FROM members WHERE is_active = 1 ORDER BY lower(CASE WHEN game_nick != \'\' THEN game_nick ELSE display_name END)');
  const votes = await all<{ user_id: number; status: 'going' | 'not_going' }>(db, 'SELECT user_id, status FROM rsvp WHERE occurrence_id = ?', occ.id);
  const auto = new Set((await all<{ user_id: number }>(db, 'SELECT user_id FROM auto_going WHERE event_id = ?', occ.event_id)).map(r => r.user_id));
  const att = new Set((await all<{ user_id: number }>(db, 'SELECT user_id FROM attendance WHERE occurrence_id = ? AND attended = 1', occ.id)).map(r => r.user_id));
  const voteMap = new Map(votes.map(v => [v.user_id, v.status] as const));
  const st: RsvpState = { going: [], notGoing: [], silent: [], present: [], vote: new Map() };
  for (const m of members) {
    const v = voteMap.get(m.user_id);
    const vac = onVacation(m, occ.date);
    if (v === 'going') { st.going.push(m); st.vote.set(m.user_id, 'going'); }
    else if (v === 'not_going') { st.notGoing.push(m); st.vote.set(m.user_id, 'not_going'); }
    else if (auto.has(m.user_id) && !vac) { st.going.push(m); st.vote.set(m.user_id, 'going'); }
    else if (!vac) st.silent.push(m);
    if (att.has(m.user_id)) st.present.push(m);
  }
  return st;
}

function names(list: MemberRow[], max = 8): string {
  const shown = list.slice(0, max).map(m => esc(memberLabel(m))).join(', ');
  return list.length > max ? `${shown} и ещё ${list.length - max}` : shown;
}

export interface Rendered { text: string; markup: { inline_keyboard: { text: string; callback_data: string }[][] } }

export function renderMessage(ev: EventRow, occ: OccurrenceRow, st: RsvpState, o: { tz: string; nowS: number; minutesBefore: number; textOverride?: string }): Rendered {
  const today = localParts(o.nowS * 1000, o.tz).date;
  const head = o.minutesBefore > 0 ? `⏰ Через ${humanDuration(o.minutesBefore * 60)}` : '🔔 Начинаем';
  const body = (o.textOverride || ev.text || '').trim();
  const lines = [head, `<b>${esc(ev.title)}</b>`];
  if (body) lines.push(esc(body));
  lines.push(`🗓 ${dateLabel(occ.date, today)}, ${ev.schedule_time}`, '');
  lines.push(`✅ <b>Пойду · ${st.going.length}</b>`);
  if (st.going.length) lines.push(names(st.going));
  lines.push(`❌ <b>Не смогу · ${st.notGoing.length}</b>`);
  if (st.notGoing.length) lines.push(names(st.notGoing));
  lines.push(`⏳ Не ответили: ${st.silent.length}`);
  const checkinOpen = o.nowS >= occ.starts_at - CHECKIN_BEFORE && o.nowS <= occ.starts_at + CHECKIN_AFTER;
  if (checkinOpen || st.present.length) lines.push(`📍 На месте: ${st.present.length}`);
  const rows = [[
    { text: `✅ Пойду · ${st.going.length}`, callback_data: `rsvp:g:${occ.id}` },
    { text: `❌ Не смогу · ${st.notGoing.length}`, callback_data: `rsvp:n:${occ.id}` },
  ]];
  if (checkinOpen) rows.push([{ text: `📍 Я на месте · ${st.present.length}`, callback_data: `ci:${occ.id}` }]);
  return { text: lines.join('\n'), markup: { inline_keyboard: rows } };
}

// ---------- отметка «Я на месте» ----------

export type CheckinResult = 'ok' | 'too_early' | 'too_late';
export async function checkIn(db: D1Database, occ: OccurrenceRow, userId: number, nowS: number): Promise<CheckinResult> {
  if (nowS < occ.starts_at - CHECKIN_BEFORE) return 'too_early';
  if (nowS > occ.starts_at + CHECKIN_AFTER) return 'too_late';
  // решение админа важнее отметки самого игрока
  await run(db,
    `INSERT INTO attendance (occurrence_id, user_id, attended, source, updated_at) VALUES (?,?,1,'self',?)
     ON CONFLICT(occurrence_id, user_id) DO UPDATE SET attended = 1, source = 'self', updated_at = excluded.updated_at
     WHERE attendance.source != 'admin'`, occ.id, userId, nowS);
  return 'ok';
}

export async function setAttendanceAdmin(db: D1Database, occId: number, userId: number, attended: boolean): Promise<void> {
  await run(db,
    `INSERT INTO attendance (occurrence_id, user_id, attended, source, updated_at) VALUES (?,?,?,'admin',?)
     ON CONFLICT(occurrence_id, user_id) DO UPDATE SET attended = excluded.attended, source = 'admin', updated_at = excluded.updated_at`,
    occId, userId, attended ? 1 : 0, nowSec());
}

// ---------- журнал сообщений и автоудаление ----------

export async function logMessage(db: D1Database, m: { chat_id: number; message_id: number; kind: string; occurrence_id?: number; minutes_before?: number; delete_at?: number | null }) {
  await run(db,
    'INSERT INTO message_log (chat_id, message_id, kind, occurrence_id, minutes_before, delete_at, created_at) VALUES (?,?,?,?,?,?,?)',
    m.chat_id, m.message_id, m.kind, m.occurrence_id ?? null, m.minutes_before ?? null, m.delete_at ?? null, nowSec());
}

export const deleteAtFor = (ev: EventRow, occ: OccurrenceRow): number | null =>
  ev.autodelete_minutes ? occ.starts_at + ev.autodelete_minutes * 60 : null;

/** Перерисовывает все живые сообщения этого вхождения (после голоса или отметки). */
export async function refreshMessages(db: D1Database, tg: Tg, ev: EventRow, occ: OccurrenceRow, tz: string, nowS: number): Promise<void> {
  const rows = await all<{ chat_id: number; message_id: number; minutes_before: number | null }>(db,
    "SELECT chat_id, message_id, minutes_before FROM message_log WHERE occurrence_id = ? AND kind = 'rsvp' AND deleted_at IS NULL", occ.id);
  if (!rows.length) return;
  const st = await rsvpState(db, occ);
  const rems = await all<ReminderRow>(db, 'SELECT * FROM reminders WHERE event_id = ?', ev.id);
  for (const r of rows) {
    const mb = r.minutes_before ?? 0;
    const r2 = renderMessage(ev, occ, st, { tz, nowS, minutesBefore: mb, textOverride: rems.find(x => x.minutes_before === mb)?.text_override });
    try { await tg.edit(r.chat_id, r.message_id, r2.text, r2.markup); }
    catch (e) { if (!(e instanceof TgError && e.permanent)) console.error('refresh failed', e); }
  }
}

export { mention };
