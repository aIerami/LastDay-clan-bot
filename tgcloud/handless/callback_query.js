import { api, db } from 'sdk';
import { setRsvp, getRsvpCounts } from '../lib/rsvp.js';
import { registerMember, markGoing } from '../lib/members.js';
import { isAdmin } from '../lib/admin.js';
import { attendance, events } from '../schema.js';

export default async function handler(callbackQuery) {
  const data = callbackQuery.data || '';
  const userId = callbackQuery.from.id;
  const username = callbackQuery.from.username || '';
  const message = callbackQuery.message;

  if (!message) {
    await api.answerCallbackQuery(callbackQuery.id, { text: 'Нет сообщения' });
    return;
  }

  const chatId = message.chat.id;
  const messageId = message.message_id;

  // ---------- RSVP ----------
  // rsvp:going:<eventId>:<YYYYMMDD>   |   rsvp:not_going:<eventId>:<YYYYMMDD>
  if (data.startsWith('rsvp:')) {
    const parts = data.split(':');
    const status = parts[1];                        // going | not_going
    const eventId = Number(parts[2]);
    const compact = parts[3];
    const dateStr = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

    await setRsvp(eventId, dateStr, userId, status);
    await registerMember(userId, username);

    if (status === 'going') {
      await markGoing(userId, username);
      await upsertAttendance(eventId, dateStr, userId, { confirmed: 1 });
    }

    const counts = await getRsvpCounts(eventId, dateStr);
    const ev = await db.select(events).where({ id: eventId }).first();
    const baseText = ev ? (ev.text || ev.title) : 'Напоминание';

    const newText =
      `${baseText}\n\n` +
      `✅ Пойду: ${counts.going}\n` +
      `❌ Не смогу: ${counts.notGoing}`;

    const keyboard = {
      inline_keyboard: [[
        { text: '✅ Пойду', callback_data: `rsvp:going:${eventId}:${compact}` },
        { text: '❌ Не смогу', callback_data: `rsvp:not_going:${eventId}:${compact}` },
      ]],
    };

    await api.editMessageText(chatId, messageId, newText, { reply_markup: keyboard });
    await api.answerCallbackQuery(callbackQuery.id, { text: 'Голос учтён' });
    return;
  }

  // ---------- Отметка пришедшего (админ) ----------
  // attended:yes:<eventId>:<YYYYMMDD>:<userId>
  if (data.startsWith('attended:')) {
    if (!isAdmin(userId)) {
      await api.answerCallbackQuery(callbackQuery.id, { text: '⛔ Только администратор' });
      return;
    }

    const parts = data.split(':');
    const flag = parts[1];                        // yes | no
    const eventId = Number(parts[2]);
    const compact = parts[3];
    const targetUserId = Number(parts[4]);
    const dateStr = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

    await upsertAttendance(eventId, dateStr, targetUserId, {
      attended: flag === 'yes' ? 1 : 0,
    });

    await api.answerCallbackQuery(callbackQuery.id, {
      text: flag === 'yes' ? 'Отмечен как пришедший' : 'Отметка снята',
    });
    return;
  }

  // ---------- Заготовка «Башня» ----------
  if (data.startsWith('tower:')) {
    await api.answerCallbackQuery(callbackQuery.id, {
      text: 'Мини-игра «Башня» появится позже',
    });
    return;
  }
}

async function upsertAttendance(eventId, occurrenceDate, userId, patch) {
  const existing = await db.select(attendance)
    .where({ event_id: eventId, occurrence_date: occurrenceDate, user_id: userId })
    .first();

  if (existing) {
    await db.update(attendance, patch).where({ id: existing.id });
  } else {
    await db.insert(attendance, {
      event_id: eventId,
      occurrence_date: occurrenceDate,
      user_id: userId,
      confirmed: patch.confirmed ?? 0,
      attended: patch.attended ?? 0,
    });
  }
}