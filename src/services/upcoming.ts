import { all } from '../db';
import type { EventRow, OccurrenceRow } from '../types';
import { addDays, localParts, localToUtcMs } from '../time';
import { matchesSchedule } from '../schedule';
import { occurrenceFor } from './occurrences';

export interface Upcoming { ev: EventRow; occ: OccurrenceRow }

/** Ближайшие вхождения включённых событий (создаёт записи в БД, чтобы на них можно было голосовать). */
export async function upcoming(db: D1Database, tz: string, nowMs: number, days: number): Promise<Upcoming[]> {
  const today = localParts(nowMs, tz).date;
  const events = await all<EventRow>(db, 'SELECT * FROM events WHERE enabled = 1');
  const out: Upcoming[] = [];
  const nowS = Math.floor(nowMs / 1000);
  for (const ev of events) {
    for (let d = today; d <= addDays(today, days); d = addDays(d, 1)) {
      if (!matchesSchedule(ev, d)) continue;
      // событие считаем «ближайшим» пока не прошло 2 часа после начала (окно отметки «Я на месте»)
      if (Math.floor(localToUtcMs(d, ev.schedule_time, tz) / 1000) + 2 * 3600 <= nowS) continue;
      out.push({ ev, occ: await occurrenceFor(db, ev, d, tz) });
    }
  }
  return out.sort((a, b) => a.occ.starts_at - b.occ.starts_at);
}
