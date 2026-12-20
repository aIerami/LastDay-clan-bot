import { api, db } from 'sdk';
import { events, reminders } from '../schema.js';
import { getLocalMs, occurrenceLocalMs, getLocalDateOffsets } from '../lib/dates.js';
import { matchesSchedule } from '../lib/events.js';

const GRACE_MS = 2 * 3600000;

export default async function handler() {
  const localMs = getLocalMs();
  const dateOffsets = getLocalDateOffsets(localMs);
  const allEvents = await db.select(events).where({ enabled: 1 }).all();

  for (const event of allEvents) {
    const allRems = await db.select(reminders).where({ event_id: event.id, enabled: 1 }).all();
    if (allRems.length === 0) continue;

    // --- Период (range): напоминания только относительно начала ---
    if (event.schedule_type === 'range') {
      if (!event.start_date) continue;
      const timeStr = event.schedule_time || '00:00';
      const startMs = occurrenceLocalMs(event.start_date, timeStr);
      for (const rem of allRems) {
        const targetMs = startMs - rem.minutes_before * 60000;
        const key = `${event.start_date}_${timeStr}_${rem.minutes_before}`;
        if (rem.last_sent_key === key) continue;
        if (localMs < targetMs) continue;
        if (localMs > targetMs + GRACE_MS) continue;
        await sendReminderMessage(event, rem, event.start_date);
        await db.update(reminders, { last_sent_key: key }).where({ id: rem.id });
      }
      continue;
    }

    // --- Остальные типы: как раньше ---
    for (const { dateStr, isoDow } of dateOffsets) {
      if (!matchesSchedule(event, dateStr, isoDow)) continue;
      const occurrenceMs = occurrenceLocalMs(dateStr, event.schedule_time);

      for (const rem of allRems) {
        const targetMs = occurrenceMs - rem.minutes_before * 60000;
        const key = `${dateStr}_${event.schedule_time}_${rem.minutes_before}`;
        if (rem.last_sent_key === key) continue;
        if (localMs < targetMs) continue;
        if (localMs > targetMs + GRACE_MS) continue;

        await sendReminderMessage(event, rem, dateStr);
        await db.update(reminders, { last_sent_key: key }).where({ id: rem.id });
      }
    }
  }
}

async function sendReminderMessage(event, rem, dateStr) {
  const baseText = rem.text_override || event.text || event.title || 'Напоминание';
  const prefix = rem.minutes_before > 0 ? `⏰ Через ${rem.minutes_before} мин: ` : '';
  const compact = dateStr.replace(/-/g, '');
  const keyboard = {
    inline_keyboard: [[
      { text: '✅ Пойду', callback_data: `rsvp:going:${event.id}:${compact}` },
      { text: '❌ Не смогу', callback_data: `rsvp:not_going:${event.id}:${compact}` },
    ]],
  };
  await api.sendMessage(event.chat_id, prefix + baseText, { reply_markup: keyboard });
}