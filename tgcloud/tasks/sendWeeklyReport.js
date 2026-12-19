import { api, db } from 'sdk';
import { rsvp, attendance, members, events } from '../schema.js';
import { ADMIN_USER_ID } from '../lib/admin.js';
import { getLocalMs, localDateStr } from '../lib/dates.js';

export default async function handler() {
  const localMs = getLocalMs();
  const today = localDateStr(localMs);

  // 7 дат: сегодня и 6 дней назад
  const dates = new Set();
  for (let i = 0; i < 7; i++) {
    const d = new Date(localMs - i * 86400000);
    const s = localDateStr(d.getTime());
    dates.add(s);
  }

  const allVotes = await db.select(rsvp).all();
  const weekVotes = allVotes.filter(v => dates.has(v.occurrence_date));

  const going = weekVotes.filter(v => v.status === 'going').length;
  const notGoing = weekVotes.filter(v => v.status === 'not_going').length;

  const activeIds = new Set(
    weekVotes.filter(v => v.status === 'going').map(v => v.user_id)
  );
  const eventsWithVotes = new Set(weekVotes.map(v => `${v.event_id}:${v.occurrence_date}`));

  const threshold = Math.floor(Date.now() / 1000) - 7 * 86400;
  const allMembers = await db.select(members).all();
  const inactive = allMembers.filter(m => m.last_going > 0 && m.last_going < threshold);

  const allAttendance = await db.select(attendance).all();
  const weekAttended = allAttendance.filter(
    a => dates.has(a.occurrence_date) && a.attended === 1
  ).length;

  const lines = [
    '📊 Еженедельный отчёт клана',
    `Период: последние 7 дней (по ${today})`,
    '',
    `📅 Вхождений событий с голосами: ${eventsWithVotes.size}`,
    `✅ Голосов «Пойду»: ${going}`,
    `❌ Голосов «Не смогу»: ${notGoing}`,
    `👥 Активных участников: ${activeIds.size}`,
    `🎯 Отмечено пришедшими: ${weekAttended}`,
    '',
    '⚠️ Не подтверждали участие 7+ дней:',
  ];

  if (inactive.length === 0) lines.push('  (таких нет)');
  else for (const m of inactive) lines.push(`  • ${m.username || `id ${m.user_id}`} (id ${m.user_id})`);

  await api.sendMessage(ADMIN_USER_ID, lines.join('\n'));
}