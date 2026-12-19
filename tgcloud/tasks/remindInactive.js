import { api, db } from 'sdk';
import { getInactiveMembers } from '../lib/members.js';
import { events } from '../schema.js';

export default async function handler() {
  const inactive = await getInactiveMembers(7);
  if (inactive.length === 0) return;

  const allEvents = await db.select(events).where({ enabled: 1 }).all();
  const titles = allEvents.slice(0, 3).map(e => `• ${e.title}`).join('\n');

  for (const m of inactive) {
    const text =
      'Привет! Ты давно не подтверждал участие в клановых мероприятиях. ' +
      'Зайди в клановый чат и нажми «✅ Пойду» на ближайшем напоминании.' +
      (titles ? `\n\nБлижайшие события:\n${titles}` : '');

    try {
      await api.sendMessage(m.user_id, text);
    } catch (e) { /* пользователь заблокировал бота */ }
  }
}