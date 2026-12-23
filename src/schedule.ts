import type { EventRow } from './types';
import { addDays, isoDowOf } from './time';

export function matchesSchedule(ev: Pick<EventRow, 'schedule_type' | 'schedule_days' | 'once_date'>, date: string): boolean {
  const dow = isoDowOf(date);
  switch (ev.schedule_type) {
    case 'once': return ev.once_date === date;
    case 'daily': return true;
    case 'weekdays': return dow <= 5;
    case 'weekends': return dow >= 6;
    case 'weekly':
      try { return (JSON.parse(ev.schedule_days || '[]') as number[]).includes(dow); } catch { return false; }
    default: return false;
  }
}

export function isRecurring(ev: Pick<EventRow, 'schedule_type'>): boolean {
  return ev.schedule_type !== 'once';
}

/** Даты [from..to] включительно, на которые выпадает событие. */
export function occurrenceDates(ev: EventRow, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (matchesSchedule(ev, d)) out.push(d);
  return out;
}
