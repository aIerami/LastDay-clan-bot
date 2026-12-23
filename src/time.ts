// Работа с датами в часовом поясе клана (IANA, с учётом переходов на летнее время).
const dtfCache = new Map<string, Intl.DateTimeFormat>();

function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export function isValidTz(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

const pad = (n: number) => (n < 10 ? '0' + n : String(n));

/** Смещение пояса относительно UTC в мс на заданный момент. */
export function tzOffsetMs(tz: string, utcMs: number): number {
  const parts = dtf(tz).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find(p => p.type === t)!.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

export interface LocalParts { date: string; time: string; isoDow: number; hour: number; minute: number; }

export function localParts(utcMs: number, tz: string): LocalParts {
  const shifted = new Date(utcMs + tzOffsetMs(tz, utcMs));
  const dow = shifted.getUTCDay();
  return {
    date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    time: `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`,
    isoDow: dow === 0 ? 7 : dow,
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** Локальные дата + время в заданном поясе → момент UTC в мс. */
export function localToUtcMs(date: string, time: string, tz: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  let guess = naive - tzOffsetMs(tz, naive);
  guess = naive - tzOffsetMs(tz, guess);
  return guess;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function isoDowOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

export function daysBetween(from: string, to: string): number {
  const f = from.split('-').map(Number), t = to.split('-').map(Number);
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(f[0], f[1] - 1, f[2])) / 86400000);
}

export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const DOW_SHORT = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const dowShort = (n: number) => DOW_SHORT[n] ?? '';

/** «Сегодня», «Завтра» или «Сб, 27 дек». */
export function dateLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Завтра';
  const [, m, d] = date.split('-').map(Number);
  return `${dowShort(isoDowOf(date))}, ${d} ${MONTHS[m - 1]}`;
}

/** «1 ч 24 мин», «45 мин», «2 д 3 ч». */
export function humanDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return h ? `${d} д ${h} ч` : `${d} д`;
  if (h > 0) return m ? `${h} ч ${m} мин` : `${h} ч`;
  return `${Math.max(m, 0)} мин`;
}

/** 'DD.MM' → 'MM-DD' (или null, если некорректно). */
export function parseBirthday(input: string): string | null {
  const m = /^\s*(\d{1,2})[.\-/](\d{1,2})\s*$/.exec(input);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > maxDay) return null;
  return `${pad(mo)}-${pad(d)}`;
}

export function formatBirthday(mmdd: string | null): string {
  if (!mmdd) return '';
  const [m, d] = mmdd.split('-').map(Number);
  return `${pad(d)}.${pad(m)}`;
}
