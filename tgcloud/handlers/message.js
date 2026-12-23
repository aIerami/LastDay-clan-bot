import { api, db } from 'sdk';
import { chats, rules, events, rsvp, countdowns } from '../schema.js';
import { isAdmin } from '../lib/admin.js';
import { getLocalMs, localDateStr, daysBetween, nowUnix, formatDateRu, convertUtc6ToMsk, getMskToday } from '../lib/dates.js';
import { matchesSchedule, getNextOccurrence } from '../lib/events.js';
import { replyTo } from '../lib/send.js';

const WEBAPP_URL = 'https://lastday-clan-bot.gololovov0909.workers.dev/';

export default async function handler(message) {
  if (!message || !message.text) return;

  const chatId = message.chat.id;
  const chatType = message.chat.type;
  const userId = message.from.id;
  const username = message.from.username || '';
  const rawText = message.text.trim();
  const text = rawText.split('@')[0].trim();


  if (chatType === 'group' || chatType === 'supergroup') {
    const existing = await db.select(chats).where({ chat_id: chatId }).first();
    if (!existing) {
      await db.insert(chats, {
        chat_id: chatId, title: message.chat.title || '',
        tz_offset: 6, thread_id: null, created_at: nowUnix(),
      });
    }
  }

  // ── /start ──
  if (text === '/start') {
    if (chatType === 'private') {
      const cmds = isAdmin(userId)
        ? '/rules, /events, /countdown, /admin'
        : '/rules, /events, /countdown';
      await replyTo(message, `Привет! Я клановый бот. Команды: ${cmds}.`);
    } else {
      await replyTo(message, 'Бот на связи. Я запомнил этот чат.');
    }
    return;
  }

  // ── /settopic — задать тему форума для проактивных сообщений ──
  if (text === '/settopic') {
    if (!isAdmin(userId)) {
      await replyTo(message, '⛔ Только администратор.');
      return;
    }
    if (chatType !== 'supergroup' || message.chat.is_forum !== true) {
      await replyTo(message, 'Эта команда работает только в супергруппе с темами (форум).');
      return;
    }
    if (message.message_thread_id) {
      await db.update(chats, { thread_id: message.message_thread_id }).where({ chat_id: chatId });
      await replyTo(message, `✅ Готово. Бот будет писать в эту тему (ID ${message.message_thread_id}).`);
    } else {
      await db.update(chats, { thread_id: null }).where({ chat_id: chatId });
      await replyTo(message, '✅ Готово. Бот будет писать в общий поток.');
    }
    return;
  }

  // ── /rules ──
  if (text === '/rules') {
    const row = await db.select(rules).where({ chat_id: chatId }).first();
    const rulesText = row
      ? row.text
      : '📜 Правила клана ещё не заданы. Администратор может добавить их в админ-панели (/admin → Правила).';
    await replyTo(message, rulesText);
    return;
  }

  // ── /admin ──
  if (text === '/admin') {
    if (!isAdmin(userId)) {
      await replyTo(message, '⛔ Доступ только для администратора.');
      return;
    }
    if (chatType !== 'private') {
      await replyTo(message, 'Открой меня в личных сообщениях и напиши /admin.');
      return;
    }
    const urlReady = typeof WEBAPP_URL === 'string'
      && WEBAPP_URL.startsWith('https://')
      && !WEBAPP_URL.includes('<') && !WEBAPP_URL.includes('>');
    if (!urlReady) {
      await replyTo(message, '✅ Ты администратор. Но WEBAPP_URL не настроен.');
      return;
    }
    await replyTo(message, 'Открой админ-панель:', {
      reply_markup: { inline_keyboard: [[
        { text: '⚙️ Открыть админку', web_app: { url: WEBAPP_URL } },
      ]] },
    });
    return;
  }

  // ── /events ──
  if (text === '/events') {
    const localMs = getLocalMs();
    const all = await db.select(events).where({ chat_id: chatId, enabled: 1 }).all();

    const upcoming = [];
    for (const e of all) {
      const info = getNextOccurrence(e, localMs);
      if (info) upcoming.push({ event: e, info });
    }
    if (upcoming.length === 0) {
      await replyTo(message, '📅 Ближайших событий нет.');
      return;
    }
    upcoming.sort((a, b) => {
      const ta = a.info.status === 'ongoing' ? -1 : a.info.msUntil;
      const tb = b.info.status === 'ongoing' ? -1 : b.info.msUntil;
      return ta - tb;
    });
    const lines = ['📅 Ближайшие события:\n'];
    for (const { event, info } of upcoming) lines.push(formatEventLine(event, info));
    await replyTo(message, lines.join('\n\n'));
    return;
  }

  // ── /attended ──
  if (text === '/attended') {
    if (!isAdmin(userId)) {
      await replyTo(message, '⛔ Доступ только для администратора.');
      return;
    }
    const localMs = getLocalMs();
    const today = localDateStr(localMs);
    const [ty, tm, td] = today.split('-').map(Number);
    const wd = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    const isoDow = wd === 0 ? 7 : wd;
    const all = await db.select(events).where({ chat_id: chatId, enabled: 1 }).all();
    const todayEvents = all.filter(e => matchesSchedule(e, today, isoDow));
    let sent = 0;
    for (const ev of todayEvents) {
      const occurrenceDate = ev.schedule_type === 'range' ? ev.start_date : today;
      const compact = occurrenceDate.replace(/-/g, '');
      const votes = await db.select(rsvp)
        .where({ event_id: ev.id, occurrence_date: occurrenceDate, status: 'going' }).all();
      if (votes.length === 0) continue;
      const rows = votes.map(v => ([
        { text: `✅ ${v.user_id}`, callback_data: `attended:yes:${ev.id}:${compact}:${v.user_id}` },
        { text: `❌ ${v.user_id}`, callback_data: `attended:no:${ev.id}:${compact}:${v.user_id}` },
      ]));
      await replyTo(message, `Отметь пришедших: «${ev.title}» (${today})`, {
        reply_markup: { inline_keyboard: rows },
      });
      sent++;
    }
    if (sent === 0) {
      await replyTo(message, 'Сегодня нет событий с голосами «Пойду».');
    }
    return;
  }

  // ── /countdown ──
  if (text === '/countdown') {
    const list = await db.select(countdowns).where({ chat_id: chatId, enabled: 1 }).all();
    if (list.length === 0) {
      await replyTo(message, 'Счётчиков пока нет. Добавь их в админ-панели.');
      return;
    }
    const today = localDateStr(getLocalMs());
    const lines = ['⏳ Счётчики до событий:'];
    for (const c of list) {
      const d = daysBetween(today, c.target_date);
      if (d > 0) lines.push(`• ${c.title} — через ${d} дн. (${c.target_date})`);
      else if (d === 0) lines.push(`• ${c.title} — СЕГОДНЯ!`);
      else lines.push(`• ${c.title} — прошло ${Math.abs(d)} дн.`);
    }
    await replyTo(message, lines.join('\n'));
    return;
  }
}

function formatEventLine(event, info) {
  const timeStr = event.schedule_time || '00:00';
  const mskToday = getMskToday();

  if (info.status === 'ongoing') {
    const endStr = info.endDate ? `и закончится ${formatDateRu(info.endDate)}` : 'бессрочно';
    const daysLeft = info.endDate ? daysBetween(mskToday, info.endDate) : null;
    let leftStr = '';
    if (daysLeft !== null) {
      if (daysLeft === 0) leftStr = ' (последний день)';
      else if (daysLeft > 0) leftStr = ` (ещё ${daysLeft} дн.)`;
    }
    return `🔴 ${event.title} — уже идёт, ${endStr}${leftStr}`;
  }

  const { mskDateStr, mskTimeStr } = convertUtc6ToMsk(info.dateStr, timeStr);
  const daysUntil = daysBetween(mskToday, mskDateStr);

  let whenStr;
  if (daysUntil === 0) whenStr = `сегодня в ${mskTimeStr} МСК`;
  else if (daysUntil === 1) whenStr = `завтра в ${mskTimeStr} МСК`;
  else if (daysUntil < 0) whenStr = `${formatDateRu(mskDateStr)} в ${mskTimeStr} МСК`;
  else whenStr = `${formatDateRu(mskDateStr)} (через ${daysUntil} дн.) в ${mskTimeStr} МСК`;

  if (event.schedule_type === 'range') {
    const endStr = info.endDate ? `, и закончится ${formatDateRu(info.endDate)}` : '';
    return `📅 ${event.title} — начнётся ${whenStr}${endStr}`;
  }
  return `📅 ${event.title} — ${whenStr}`;
}