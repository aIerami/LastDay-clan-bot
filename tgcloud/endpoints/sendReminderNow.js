import { api, db } from 'sdk';
import { events } from '../schema.js';
import { isAdmin } from '../lib/admin.js';
import { getLocalMs, localDateStr } from '../lib/dates.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');
  const eventId = Number(input.id);
  const ev = await db.select(events).where({ id: eventId }).first();
  if (!ev) throw new Error('NOT_FOUND');
  const today = localDateStr(getLocalMs());
  // Для range RSVP привязан к дате старта, для остальных — к сегодня
  const occurrenceDate = ev.schedule_type === 'range' ? ev.start_date : today;
  const compact = occurrenceDate.replace(/-/g, '');
  const keyboard = {
    inline_keyboard: [[
      { text: '✅ Пойду', callback_data: `rsvp:going:${ev.id}:${compact}` },
      { text: '❌ Не смогу', callback_data: `rsvp:not_going:${ev.id}:${compact}` },
    ]],
  };
  await api.sendMessage(ev.chat_id, ev.text || ev.title || 'Напоминание', {
    reply_markup: keyboard,
  });
  return { ok: true };
}