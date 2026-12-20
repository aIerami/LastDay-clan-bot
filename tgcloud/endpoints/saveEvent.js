import { db } from 'sdk';
import { events, reminders } from '../schema.js';
import { isAdmin } from '../lib/admin.js';
import { nowUnix } from '../lib/dates.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');
  if (!input || !input.title || !input.chat_id || !input.schedule_type) {
    throw new Error('INVALID_INPUT');
  }
  if (input.schedule_type !== 'range' && !input.schedule_time) {
    throw new Error('INVALID_INPUT');
  }
  if (input.schedule_type === 'range' && (!input.start_date || !input.end_date)) {
    throw new Error('INVALID_INPUT');
  }

  const scheduleDaysJson = Array.isArray(input.schedule_days)
    ? JSON.stringify(input.schedule_days) : '';
  const patch = {
    chat_id: Number(input.chat_id),
    title: String(input.title),
    text: String(input.text || ''),
    schedule_type: String(input.schedule_type),
    schedule_days: scheduleDaysJson,
    schedule_time: String(input.schedule_time || '00:00'),
    once_date: input.once_date ? String(input.once_date) : '',
    start_date: input.start_date ? String(input.start_date) : '',
    end_date: input.end_date ? String(input.end_date) : '',
    enabled: input.enabled ? 1 : 0,
  };
  let eventId = input.id ? Number(input.id) : null;
  if (eventId) {
    await db.update(events, patch).where({ id: eventId });
  } else {
    const res = await db.insert(events, { ...patch, created_at: nowUnix() });
    eventId = res.id || res.insertId || res;
  }
  const existingRems = await db.select(reminders).where({ event_id: eventId }).all();
  const incoming = input.reminders || [];
  const incomingByOffset = {};
  for (const r of incoming) incomingByOffset[Number(r.minutes_before)] = r;
  for (const ex of existingRems) {
    if (!(ex.minutes_before in incomingByOffset)) {
      await db.delete(reminders).where({ id: ex.id });
    }
  }
  for (const offsetStr of Object.keys(incomingByOffset)) {
    const offset = Number(offsetStr);
    const r = incomingByOffset[offsetStr];
    const ex = existingRems.find(e => e.minutes_before === offset);
    if (ex) {
      await db.update(reminders, {
        text_override: r.text_override || '', enabled: r.enabled ? 1 : 0,
      }).where({ id: ex.id });
    } else {
      await db.insert(reminders, {
        event_id: eventId, minutes_before: offset,
        text_override: r.text_override || '', enabled: r.enabled ? 1 : 0,
        last_sent_key: '',
      });
    }
  }
  return { ok: true, id: eventId };
}