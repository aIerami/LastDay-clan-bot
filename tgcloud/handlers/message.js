import { api, db } from 'sdk';
import { chats, rules, events, rsvp, countdowns } from '../schema.js';
import { isAdmin } from '../lib/admin.js';
import { getLocalMs, localDateStr, daysBetween, nowUnix } from '../lib/dates.js';
import { matchesSchedule } from '../lib/events.js';

// URL админки (Mini App). Пока пусто — кнопка не отправляется.
// Когда задеплоишь фронт, впиши сюда что-то вроде "https://app12345.tgcloud.ai/"
const WEBAPP_URL = '';

export default async function handler(message) {
  if (!message || !message.text) return;

  const chatId = message.chat.id;
  const chatType = message.chat.type;
  const userId = message.from.id;
  const username = message.from.username || '';
  const text = message.text.trim();

  // Автосохранение чата (в группах)
  if (chatType === 'group' || chatType === 'supergroup') {
    const existing = await db.select(chats).where({ chat_id: chatId }).first();
    if (!existing) {
      await db.insert(chats, {
        chat_id: chatId,
        title: message.chat.title || '',
        tz_offset: 6,
        created_at: nowUnix(),
      });
    }
  }

  // /start
  if (text === '/start') {
    if (chatType === 'private') {
      await api.sendMessage(chatId, 'Привет! Я клановый бот. Команды: /rules, /admin, /events, /countdown.');
    } else {
      await api.sendMessage(chatId, 'Бот на связи. Я запомнил этот чат.');
    }
    return;
  }

  // /rules — читаем из БД для этого чата
  if (text === '/rules') {
    const row = await db.select(rules).where({ chat_id: chatId }).first();
    const rulesText = row
      ? row.text
      : '📜 Правила клана ещё не заданы. Администратор может добавить их в админ-панели (/admin → Правила).';
    await api.sendMessage(chatId, rulesText);
    return;
  }

  // /admin — web_app-кнопка (только в личке и только админу)
  if (text === '/admin') {
    if (!isAdmin(userId)) {
      await api.sendMessage(chatId, '⛔ Доступ только для администратора.');
      return;
    }
    if (chatType !== 'private') {
      await api.sendMessage(chatId, 'Открой меня в личных сообщениях и напиши /admin.');
      return;
    }

    // Проверяем, что URL настроен и не содержит placeholder-символов.
    const urlReady =
      typeof WEBAPP_URL === 'string' &&
      WEBAPP_URL.startsWith('https://') &&
      !WEBAPP_URL.includes('<') &&
      !WEBAPP_URL.includes('>');

    if (!urlReady) {
      await api.sendMessage(
        chatId,
        '✅ Ты администратор. Но Mini App ещё не задеплоен — ' +
        'впиши реальный URL в константу WEBAPP_URL в handlers/message.js, ' +
        'когда появится доступ к Serverless.'
      );
      return;
    }

    await api.sendMessage(chatId, 'Открой админ-панель:', {
      reply_markup: {
        inline_keyboard: [[
          { text: '⚙️ Открыть админку', web_app: { url: WEBAPP_URL } },
        ]],
      },
    });
    return;
  }

  // /events — что сегодня по расписанию в этом чате
  if (text === '/events') {
    const localMs = getLocalMs();
    const today = localDateStr(localMs);
    const [ty, tm, td] = today.split('-').map(Number);
    const wd = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    const isoDow = wd === 0 ? 7 : wd;

    const all = await db.select(events).where({ chat_id: chatId, enabled: 1 }).all();
    const todayEvents = all.filter(e => matchesSchedule(e, today, isoDow));

    if (todayEvents.length === 0) {
      await api.sendMessage(chatId, `📅 На ${today} событий нет.`);
      return;
    }
    const lines = [`📅 События на ${today}:`];
    for (const e of todayEvents) lines.push(`• ${e.schedule_time} — ${e.title}`);
    await api.sendMessage(chatId, lines.join('\n'));
    return;
  }

  // /attended — отметить пришедших (админ)
  if (text === '/attended') {
    if (!isAdmin(userId)) {
      await api.sendMessage(chatId, '⛔ Доступ только для администратора.');
      return;
    }

    const localMs = getLocalMs();
    const today = localDateStr(localMs);
    const [ty, tm, td] = today.split('-').map(Number);
    const wd = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    const isoDow = wd === 0 ? 7 : wd;
    const compact = today.replace(/-/g, '');

    const all = await db.select(events).where({ chat_id: chatId, enabled: 1 }).all();
    const todayEvents = all.filter(e => matchesSchedule(e, today, isoDow));

    let sent = 0;
    for (const ev of todayEvents) {
      const votes = await db.select(rsvp)
        .where({ event_id: ev.id, occurrence_date: today, status: 'going' })
        .all();
      if (votes.length === 0) continue;

      const rows = votes.map(v => ([
        { text: `✅ ${v.user_id}`, callback_data: `attended:yes:${ev.id}:${compact}:${v.user_id}` },
        { text: `❌ ${v.user_id}`, callback_data: `attended:no:${ev.id}:${compact}:${v.user_id}` },
      ]));

      await api.sendMessage(
        chatId,
        `Отметь пришедших: «${ev.title}» (${today})`,
        { reply_markup: { inline_keyboard: rows } }
      );
      sent++;
    }

    if (sent === 0) {
      await api.sendMessage(chatId, 'Сегодня нет событий с голосами «Пойду».');
    }
    return;
  }

  // /countdown — список счётчиков до событий
  if (text === '/countdown') {
    const list = await db.select(countdowns).where({ chat_id: chatId, enabled: 1 }).all();
    if (list.length === 0) {
      await api.sendMessage(chatId, 'Счётчиков пока нет. Добавь их в админ-панели.');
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
    await api.sendMessage(chatId, lines.join('\n'));
    return;
  }
}