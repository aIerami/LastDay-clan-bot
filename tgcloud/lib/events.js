import { localDateStr, localIsoDow, occurrenceLocalMs } from './dates.js';

export function matchesSchedule(event, dateStr, isoDow) {
  if (event.schedule_type === 'range') {
    if (!event.start_date || !event.end_date) return false;
    return dateStr >= event.start_date && dateStr <= event.end_date;
  }
  // Опциональные границы для повторяющихся/разовых (если заданы в БД)
  if (event.start_date && dateStr < event.start_date) return false;
  if (event.end_date && dateStr > event.end_date) return false;

  if (event.schedule_type === 'once') return event.once_date === dateStr;
  if (event.schedule_type === 'daily') return true;
  if (event.schedule_type === 'weekdays') return isoDow >= 1 && isoDow <= 5;
  if (event.schedule_type === 'weekends') return isoDow >= 6 && isoDow <= 7;
  if (event.schedule_type === 'weekly') {
    try { return JSON.parse(event.schedule_days || '[]').includes(isoDow); }
    catch { return false; }
  }
  return false;
}

export function dayLabel(isoDow) {
  return { 1:'Пн', 2:'Вт', 3:'Ср', 4:'Чт', 5:'Пт', 6:'Сб', 7:'Вс' }[isoDow] || '';
}

/**
 * Возвращает ближайшее вхождение события или null.
 * Формат ответа:
 *   { status: 'upcoming'|'ongoing', dateStr, msUntil, startDate?, endDate? }
 */
export function getNextOccurrence(event, localMs) {
  const today = localDateStr(localMs);
  const timeStr = event.schedule_time || '00:00';

  // --- Период (range) ---
  if (event.schedule_type === 'range') {
    if (!event.start_date) return null;
    const end = event.end_date || event.start_date;
    const startMs = occurrenceLocalMs(event.start_date, timeStr);
    if (localMs < startMs) {
      return { status: 'upcoming', dateStr: event.start_date,
               startDate: event.start_date, endDate: event.end_date,
               msUntil: startMs - localMs };
    }
    if (today <= end) {
      return { status: 'ongoing', dateStr: event.start_date,
               startDate: event.start_date, endDate: event.end_date, msUntil: 0 };
    }
    return null;
  }

  // --- Разовое (once) ---
  if (event.schedule_type === 'once') {
    if (!event.once_date || event.once_date < today) return null;
    const occMs = occurrenceLocalMs(event.once_date, timeStr);
    if (event.once_date === today && occMs < localMs) return null;
    return { status: 'upcoming', dateStr: event.once_date, msUntil: occMs - localMs };
  }

  // --- Повторяющиеся: ищем вперёд до 14 дней ---
  let searchStartStr = today;
  if (event.start_date && event.start_date > today) searchStartStr = event.start_date;
  const searchStartMs = occurrenceLocalMs(searchStartStr, '00:00');
  for (let offset = 0; offset <= 14; offset++) {
    const checkMs = searchStartMs + offset * 86400000;
    const dateStr = localDateStr(checkMs);
    if (event.end_date && dateStr > event.end_date) break;
    const isoDow = localIsoDow(checkMs);
    if (!matchesSchedule(event, dateStr, isoDow)) continue;
    const occMs = occurrenceLocalMs(dateStr, timeStr);
    if (dateStr === today && occMs < localMs) continue;  // уже прошло сегодня
    return { status: 'upcoming', dateStr, msUntil: occMs - localMs };
  }
  return null;
}