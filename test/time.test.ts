import { describe, it, expect } from 'vitest';
import { localParts, localToUtcMs, addDays, isoDowOf, parseBirthday, humanDuration, dateLabel } from '../src/time';
import { matchesSchedule } from '../src/schedule';

describe('time', () => {
  it('Omsk is UTC+6', () => {
    const utc = Date.UTC(2026, 11, 21, 13, 0); // 13:00 UTC
    expect(localParts(utc, 'Asia/Omsk')).toMatchObject({ date: '2026-12-21', time: '19:00', isoDow: 1 });
  });
  it('local → utc round trip, with date rollover', () => {
    const ms = localToUtcMs('2026-12-21', '02:30', 'Asia/Omsk');
    expect(new Date(ms).toISOString()).toBe('2026-12-20T20:30:00.000Z');
    expect(localParts(ms, 'Asia/Omsk').time).toBe('02:30');
  });
  it('handles DST (Europe/Moscow no DST; Europe/Berlin has)', () => {
    expect(new Date(localToUtcMs('2026-07-01', '12:00', 'Europe/Berlin')).toISOString()).toBe('2026-07-01T10:00:00.000Z');
    expect(new Date(localToUtcMs('2026-12-01', '12:00', 'Europe/Berlin')).toISOString()).toBe('2026-12-01T11:00:00.000Z');
    expect(new Date(localToUtcMs('2026-12-01', '12:00', 'Europe/Moscow')).toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });
  it('dates', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(isoDowOf('2026-12-21')).toBe(1);
    expect(isoDowOf('2026-12-27')).toBe(7);
  });
  it('birthday parse', () => {
    expect(parseBirthday('5.3')).toBe('03-05');
    expect(parseBirthday('29.02')).toBe('02-29');
    expect(parseBirthday('31.04')).toBeNull();
    expect(parseBirthday('abc')).toBeNull();
  });
  it('labels', () => {
    expect(humanDuration(84 * 60)).toBe('1 ч 24 мин');
    expect(dateLabel('2026-12-21', '2026-12-21')).toBe('Сегодня');
    expect(dateLabel('2026-12-27', '2026-12-21')).toBe('Вс, 27 дек');
  });
});

describe('schedule', () => {
  const base = { schedule_days: '[]', once_date: null } as const;
  it('types', () => {
    expect(matchesSchedule({ ...base, schedule_type: 'daily' }, '2026-12-21')).toBe(true);
    expect(matchesSchedule({ ...base, schedule_type: 'weekdays' }, '2026-12-26')).toBe(false); // суббота
    expect(matchesSchedule({ ...base, schedule_type: 'weekends' }, '2026-12-26')).toBe(true);
    expect(matchesSchedule({ schedule_type: 'weekly', schedule_days: '[1,3]', once_date: null }, '2026-12-23')).toBe(true);
    expect(matchesSchedule({ schedule_type: 'once', schedule_days: '[]', once_date: '2026-12-27' }, '2026-12-27')).toBe(true);
    expect(matchesSchedule({ schedule_type: 'once', schedule_days: '[]', once_date: '2026-12-27' }, '2026-12-28')).toBe(false);
  });
});
