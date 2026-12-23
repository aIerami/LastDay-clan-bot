import { all, first, run, nowSec } from '../db';
import type { EventRow, ReminderRow, ScheduleType } from '../types';
import { isDate, isTime } from '../time';

export interface EventInput {
  id?: number;
  chat_id: number;
  thread_id?: number | null;
  title: string;
  text?: string;
  schedule_type: ScheduleType;
  schedule_days?: number[];
  schedule_time: string;
  once_date?: string | null;
  enabled?: boolean;
  /** null/undefined у повторяющихся → 120 по умолчанию; 0 → не стирать */
  autodelete_minutes?: number | null;
  track_attendance?: boolean;
  reminders?: { minutes_before: number; text_override?: string; enabled?: boolean }[];
}

const TYPES = ['daily', 'weekdays', 'weekends', 'weekly', 'once'];
export const DEFAULT_AUTODELETE = 120;

export async function listEvents(db: D1Database): Promise<(EventRow & { reminders: ReminderRow[] })[]> {
  const evs = await all<EventRow>(db, 'SELECT * FROM events ORDER BY enabled DESC, schedule_time, id');
  const rems = await all<ReminderRow>(db, 'SELECT * FROM reminders ORDER BY minutes_before DESC');
  return evs.map(e => ({ ...e, reminders: rems.filter(r => r.event_id === e.id) }));
}

export const getEvent = (db: D1Database, id: number) => first<EventRow>(db, 'SELECT * FROM events WHERE id = ?', id);
export const getReminders = (db: D1Database, eventId: number) =>
  all<ReminderRow>(db, 'SELECT * FROM reminders WHERE event_id = ? ORDER BY minutes_before DESC', eventId);

export async function saveEvent(db: D1Database, input: EventInput): Promise<number> {
  const title = String(input.title ?? '').trim().slice(0, 80);
  if (!title || !Number.isFinite(input.chat_id) || !TYPES.includes(input.schedule_type) || !isTime(input.schedule_time)) throw new Error('INVALID_INPUT');
  if (input.schedule_type === 'once' && !isDate(input.once_date)) throw new Error('INVALID_INPUT');
  let days: number[] = [];
  if (input.schedule_type === 'weekly') {
    days = [...new Set((input.schedule_days ?? []).map(Number))].filter(d => d >= 1 && d <= 7).sort();
    if (!days.length) throw new Error('INVALID_INPUT');
  }
  const recurring = input.schedule_type !== 'once';
  let auto: number | null;
  if (input.autodelete_minutes === 0) auto = null;
  else if (input.autodelete_minutes == null) auto = recurring ? DEFAULT_AUTODELETE : null;
  else auto = Math.min(Math.max(Math.round(Number(input.autodelete_minutes)), 5), 7 * 24 * 60);

  const now = nowSec();
  const vals = [
    input.chat_id, input.thread_id ?? null, title, String(input.text ?? '').trim().slice(0, 1000),
    input.schedule_type, JSON.stringify(days), input.schedule_time,
    input.schedule_type === 'once' ? input.once_date : null,
    input.enabled === false ? 0 : 1, auto, input.track_attendance === false ? 0 : 1,
  ];
  let id = input.id ? Number(input.id) : 0;
  if (id) {
    const exists = await getEvent(db, id);
    if (!exists) throw new Error('NOT_FOUND');
    await run(db,
      `UPDATE events SET chat_id=?, thread_id=?, title=?, text=?, schedule_type=?, schedule_days=?, schedule_time=?, once_date=?,
       enabled=?, autodelete_minutes=?, track_attendance=?, updated_at=? WHERE id=?`, ...vals, now, id);
  } else {
    const r = await run(db,
      `INSERT INTO events (chat_id, thread_id, title, text, schedule_type, schedule_days, schedule_time, once_date, enabled, autodelete_minutes, track_attendance, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...vals, now, now);
    id = r.lastId;
  }

  if (input.reminders) {
    const wanted = new Map<number, { text: string; enabled: number }>();
    for (const r of input.reminders) {
      const m = Math.round(Number(r.minutes_before));
      if (!Number.isFinite(m) || m < 0 || m > 7 * 24 * 60) throw new Error('INVALID_INPUT');
      wanted.set(m, { text: String(r.text_override ?? '').slice(0, 1000), enabled: r.enabled === false ? 0 : 1 });
    }
    await run(db, `DELETE FROM reminders WHERE event_id = ? AND minutes_before NOT IN (${[...wanted.keys(), -1].map(() => '?').join(',')})`, id, ...wanted.keys(), -1);
    for (const [m, v] of wanted) {
      await run(db,
        `INSERT INTO reminders (event_id, minutes_before, text_override, enabled) VALUES (?,?,?,?)
         ON CONFLICT(event_id, minutes_before) DO UPDATE SET text_override = excluded.text_override, enabled = excluded.enabled`,
        id, m, v.text, v.enabled);
    }
  }
  return id;
}

export async function deleteEvent(db: D1Database, id: number): Promise<void> {
  await run(db, 'DELETE FROM reminders WHERE event_id = ?', id);
  await run(db, 'DELETE FROM auto_going WHERE event_id = ?', id);
  await run(db, 'DELETE FROM events WHERE id = ?', id);
  await run(db, "DELETE FROM occurrences WHERE event_id = ? AND status = 'open'", id);
  // история явки (occurrences, rsvp, attendance) остаётся для статистики
}
