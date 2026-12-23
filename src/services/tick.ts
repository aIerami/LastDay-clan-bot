import { all, first, run, getSetting, setSetting, DEFAULT_TZ } from '../db';
import type { EventRow, MemberRow, OccurrenceRow, ReminderRow } from '../types';
import { dateLabel, localParts } from '../time';
import { esc, TgError, type Tg } from '../telegram';
import { memberLabel, mention, onVacation } from './members';
import { publishDue } from './announcements';
import { weeklyReport } from './report';
import { deleteAtFor, ensureOccurrences, logMessage, renderMessage, rsvpState, CHECKIN_AFTER } from './occurrences';

export interface TickCtx { db: D1Database; tg: Tg; adminIds: number[]; nowMs: number; tz?: string }

const GRACE = 2 * 3600; // сколько после срока ещё можно догнать пропущенное напоминание

export async function getTz(db: D1Database): Promise<string> { return getSetting(db, 'tz', DEFAULT_TZ); }

function inQuiet(time: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export async function tick(ctx: TickCtx): Promise<void> {
  const tz = ctx.tz ?? await getTz(ctx.db);
  const steps: [string, () => Promise<void>][] = [
    ['occurrences', () => ensureOccurrences(ctx.db, tz, ctx.nowMs)],
    ['reminders', () => sendDueReminders(ctx, tz)],
    ['close', () => closeFinished(ctx, tz)],
    ['cleanup', () => deleteExpired(ctx)],
    ['announcements', () => publishDue(ctx.db, ctx.tg, ctx.nowMs)],
    ['birthdays', () => birthdays(ctx, tz)],
    ['anniversaries', () => anniversaries(ctx, tz)],
    ['weekly', () => weeklyReport(ctx, tz)],
    ['housekeeping', () => housekeeping(ctx)],
  ];
  for (const [name, fn] of steps) {
    try { await fn(); } catch (e) { console.error(`tick step "${name}" failed:`, e instanceof Error ? e.message : e); }
  }
}

// ---------- напоминания ----------

export async function sendDueReminders(ctx: TickCtx, tz: string): Promise<void> {
  const { db, tg } = ctx;
  const nowS = Math.floor(ctx.nowMs / 1000);
  const occs = await all<OccurrenceRow>(db, "SELECT * FROM occurrences WHERE status = 'open' AND starts_at > ? AND starts_at < ?", nowS - GRACE, nowS + 8 * 86400);
  for (const occ of occs) {
    const ev = await first<EventRow>(db, 'SELECT * FROM events WHERE id = ? AND enabled = 1', occ.event_id);
    if (!ev) continue;
    const rems = await all<ReminderRow>(db, 'SELECT * FROM reminders WHERE event_id = ? AND enabled = 1 ORDER BY minutes_before DESC', ev.id);
    const positive = rems.filter(r => r.minutes_before > 0).map(r => r.minutes_before);
    const dmOffset = positive.length ? Math.min(...positive) : 0;
    for (const rem of rems) {
      const fireAt = occ.starts_at - rem.minutes_before * 60;
      if (nowS < fireAt || nowS > fireAt + GRACE) continue;
      // «захват»: только тот, кто вставил строку, отправляет сообщение — дублей не будет
      const claim = await run(db, 'INSERT OR IGNORE INTO reminder_sends (occurrence_id, minutes_before, sent_at) VALUES (?,?,?)', occ.id, rem.minutes_before, nowS);
      if (claim.changes === 0) continue;
      try {
        await sendReminder(ctx, tz, ev, occ, rem, rem.minutes_before === dmOffset);
      } catch (e) {
        const permanent = e instanceof TgError && e.permanent;
        console.error(`reminder ${ev.id}/${occ.date}/${rem.minutes_before} failed:`, e instanceof Error ? e.message : e);
        if (!permanent) await run(db, 'DELETE FROM reminder_sends WHERE occurrence_id = ? AND minutes_before = ?', occ.id, rem.minutes_before); // повторим в следующую минуту
      }
    }
  }
}

async function sendReminder(ctx: TickCtx, tz: string, ev: EventRow, occ: OccurrenceRow, rem: ReminderRow, withDm: boolean) {
  const { db, tg } = ctx;
  const nowS = Math.floor(ctx.nowMs / 1000);
  const st = await rsvpState(db, occ);
  const r = renderMessage(ev, occ, st, { tz, nowS, minutesBefore: rem.minutes_before, textOverride: rem.text_override });
  const deleteAt = deleteAtFor(ev, occ);
  const msgId = await tg.send(ev.chat_id, r.text, { thread_id: ev.thread_id, reply_markup: r.markup });
  await logMessage(db, { chat_id: ev.chat_id, message_id: msgId, kind: 'rsvp', occurrence_id: occ.id, minutes_before: rem.minutes_before, delete_at: deleteAt });
  if (!withDm) return;

  // личные напоминания: только тем, кто идёт и сам включил их; ночью не беспокоим
  const local = localParts(ctx.nowMs, tz).time;
  const quiet = inQuiet(local, await getSetting(db, 'quiet_start', '23:00'), await getSetting(db, 'quiet_end', '08:00'));
  if (quiet) return;
  for (const m of st.going) {
    if (!m.dm_open || !m.dm_reminders) continue;
    try {
      const mid = await tg.send(m.user_id, `⏰ ${rem.minutes_before > 0 ? 'Скоро' : 'Начинается'}: <b>${esc(ev.title)}</b> в ${ev.schedule_time}`);
      await logMessage(db, { chat_id: m.user_id, message_id: mid, kind: 'dm', occurrence_id: occ.id, delete_at: deleteAt });
    } catch { /* заблокировал бота — пропускаем */ }
  }
}

/** Напомнить тем, кто ещё не ответил (кнопка админа или /ping). */
export async function pingSilent(ctx: TickCtx, tz: string, ev: EventRow, occ: OccurrenceRow): Promise<number> {
  const { db, tg } = ctx;
  const st = await rsvpState(db, occ);
  if (!st.silent.length) return 0;
  const today = localParts(ctx.nowMs, tz).date;
  const deleteAt = deleteAtFor(ev, occ);
  for (let i = 0; i < st.silent.length; i += 20) {
    const chunk = st.silent.slice(i, i + 20);
    const text = `⏳ <b>${esc(ev.title)}</b> · ${dateLabel(occ.date, today)}, ${ev.schedule_time}\nОтветьте, пожалуйста, кнопкой выше: ${chunk.map(mention).join(', ')}`;
    const id = await tg.send(ev.chat_id, text, { thread_id: ev.thread_id });
    await logMessage(db, { chat_id: ev.chat_id, message_id: id, kind: 'ping', occurrence_id: occ.id, delete_at: deleteAt });
  }
  return st.silent.length;
}

// ---------- закрытие события и итог ----------

export async function closeFinished(ctx: TickCtx, tz: string): Promise<void> {
  const { db, tg } = ctx;
  const nowS = Math.floor(ctx.nowMs / 1000);
  const occs = await all<OccurrenceRow>(db, "SELECT * FROM occurrences WHERE status = 'open' AND starts_at + ? <= ?", CHECKIN_AFTER, nowS);
  for (const occ of occs) {
    const closed = await run(db, "UPDATE occurrences SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'", nowS, occ.id);
    if (closed.changes === 0) continue;
    const ev = await first<EventRow>(db, 'SELECT * FROM events WHERE id = ?', occ.event_id);
    if (!ev || !ev.track_attendance) continue;
    // если о событии никого не оповещали и никто не отвечал (бот лежал, событие создали задним числом), в статистику оно не идёт
    const announced = await first(db, 'SELECT 1 AS x FROM reminder_sends WHERE occurrence_id = ? UNION SELECT 1 FROM rsvp WHERE occurrence_id = ? LIMIT 1', occ.id, occ.id);
    if (!announced) continue;
    const members = await all<MemberRow>(db, 'SELECT * FROM members WHERE is_active = 1');
    const expected = members.filter(m => !onVacation(m, occ.date));
    for (const m of expected) await run(db, 'INSERT OR IGNORE INTO expected (occurrence_id, user_id) VALUES (?, ?)', occ.id, m.user_id);
    const present = new Set((await all<{ user_id: number }>(db, 'SELECT user_id FROM attendance WHERE occurrence_id = ? AND attended = 1', occ.id)).map(r => r.user_id));
    const going = (await all<{ user_id: number }>(db, "SELECT user_id FROM rsvp WHERE occurrence_id = ? AND status = 'going'", occ.id)).map(r => r.user_id);
    const goingMissed = expected.filter(m => going.includes(m.user_id) && !present.has(m.user_id));
    const today = localParts(ctx.nowMs, tz).date;
    const text =
      `📋 <b>Итог: ${esc(ev.title)}</b> · ${dateLabel(occ.date, today)}, ${ev.schedule_time}\n` +
      `Пришли: <b>${expected.filter(m => present.has(m.user_id)).length} из ${expected.length}</b>` +
      (goingMissed.length ? `\nОбещали, но не отметились: ${goingMissed.slice(0, 15).map(m => esc(memberLabel(m))).join(', ')}${goingMissed.length > 15 ? '…' : ''}` : '');
    for (const adminId of ctx.adminIds) {
      try { await tg.send(adminId, text); } catch { /* админ не открывал бота в личке */ }
    }
  }
}

// ---------- автоудаление ----------

export async function deleteExpired(ctx: TickCtx): Promise<void> {
  const { db, tg } = ctx;
  const nowS = Math.floor(ctx.nowMs / 1000);
  const rows = await all<{ id: number; chat_id: number; message_id: number }>(db,
    'SELECT id, chat_id, message_id FROM message_log WHERE deleted_at IS NULL AND delete_at IS NOT NULL AND delete_at <= ? ORDER BY delete_at LIMIT 40', nowS);
  for (const r of rows) {
    try {
      await tg.remove(r.chat_id, r.message_id);
    } catch (e) {
      // 400/403: уже удалено, старше 48 ч или бота выгнали — повторять не нужно
      if (!(e instanceof TgError && e.permanent)) { console.error('delete failed', e); continue; }
    }
    await run(db, 'UPDATE message_log SET deleted_at = ? WHERE id = ?', nowS, r.id);
  }
}

// ---------- дни рождения ----------

export async function birthdays(ctx: TickCtx, tz: string): Promise<void> {
  const { db, tg } = ctx;
  const lp = localParts(ctx.nowMs, tz);
  if (lp.hour < 9) return;
  if ((await getSetting(db, 'birthday_last')) === lp.date) return;
  await setSetting(db, 'birthday_last', lp.date);
  const chatId = Number(await getSetting(db, 'clan_chat_id', '0'));
  if (!chatId) return;
  const [y, m, d] = lp.date.split('-').map(Number);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const keys = [`${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`];
  if (m === 2 && d === 28 && !leap) keys.push('02-29'); // 29 февраля празднуем 28-го в невисокосный год
  const rows = await all<MemberRow>(db,
    `SELECT * FROM members WHERE is_active = 1 AND birthday_public = 1 AND birthday IN (${keys.map(() => '?').join(',')})`, ...keys);
  if (!rows.length) return;
  const threadId = Number(await getSetting(db, 'clan_thread_id', '0')) || null;
  const id = await tg.send(chatId, `🎂 Сегодня день рождения: ${rows.map(mention).join(', ')}. Поздравляем!`, { thread_id: threadId });
  await logMessage(db, { chat_id: chatId, message_id: id, kind: 'other', delete_at: Math.floor(ctx.nowMs / 1000) + 24 * 3600 });
}

// ---------- годовщины в клане (по желанию, дату вступления задаёт админ) ----------

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};

export async function anniversaries(ctx: TickCtx, tz: string): Promise<void> {
  const { db, tg } = ctx;
  if ((await getSetting(db, 'anniversaries', '0')) !== '1') return;
  const lp = localParts(ctx.nowMs, tz);
  if (lp.hour < 9) return;
  if ((await getSetting(db, 'anniv_last')) === lp.date) return;
  await setSetting(db, 'anniv_last', lp.date);
  const chatId = Number(await getSetting(db, 'clan_chat_id', '0'));
  if (!chatId) return;
  const [y, m, d] = lp.date.split('-').map(Number);
  const leap = (yy: number) => (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
  const keys = [`${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`];
  if (m === 2 && d === 28 && !leap(y)) keys.push('02-29');
  const rows = await all<MemberRow>(db, `SELECT * FROM members WHERE is_active = 1 AND joined_on IS NOT NULL AND substr(joined_on, 6) IN (${keys.map(() => '?').join(',')})`, ...keys);
  const items = rows.map(r => ({ r, years: y - Number(r.joined_on!.slice(0, 4)) })).filter(x => x.years >= 1);
  if (!items.length) return;
  const threadId = Number(await getSetting(db, 'clan_thread_id', '0')) || null;
  const text = '🎖 Годовщина в клане:\n' + items.map(x => `${mention(x.r)} — ${x.years} ${plural(x.years, 'год', 'года', 'лет')}`).join('\n');
  const id = await tg.send(chatId, text, { thread_id: threadId });
  await logMessage(db, { chat_id: chatId, message_id: id, kind: 'other', delete_at: Math.floor(ctx.nowMs / 1000) + 24 * 3600 });
}

// ---------- уборка ----------

async function housekeeping(ctx: TickCtx): Promise<void> {
  const nowS = Math.floor(ctx.nowMs / 1000);
  await run(ctx.db, 'DELETE FROM processed_updates WHERE at < ?', nowS - 3 * 86400);
  await run(ctx.db, 'DELETE FROM message_log WHERE deleted_at IS NOT NULL AND deleted_at < ?', nowS - 14 * 86400);
}
