const TZ_OFFSET_HOURS = 6;

// "Локальное время" как ms с epoch (сдвинутое на UTC+6)
export function getLocalMs(tzOffsetHours = TZ_OFFSET_HOURS) {
  return Date.now() + tzOffsetHours * 3600000;
}

export function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

export function localDateStr(localMs) {
  const d = new Date(localMs);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function localTimeStr(localMs) {
  const d = new Date(localMs);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function localIsoDow(localMs) {
  const d = new Date(localMs);
  const wd = d.getUTCDay();
  return wd === 0 ? 7 : wd;
}

// ms "локального времени" для конкретной даты/времени
export function occurrenceLocalMs(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm);
}

// Вчера / сегодня / завтра в локальном времени
export function getLocalDateOffsets(localMs) {
  const d = new Date(localMs);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  const results = [];
  for (let off = -1; off <= 1; off++) {
    const dd = new Date(Date.UTC(y, m, day + off));
    const dateStr = `${dd.getUTCFullYear()}-${pad(dd.getUTCMonth() + 1)}-${pad(dd.getUTCDate())}`;
    const wd = dd.getUTCDay();
    results.push({ dateStr, isoDow: wd === 0 ? 7 : wd });
  }
  return results;
}

export function nowUnix() {
  return Math.floor(Date.now() / 1000);
}

export function daysBetween(fromDateStr, toDateStr) {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

const MONTHS_RU = ['января','февраля','марта','апреля','мая','июня',
                   'июля','августа','сентября','октября','ноября','декабря'];

export function formatDateRu(dateStr) {
  if (!dateStr) return '';
  const [, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTHS_RU[m - 1]}`;
}