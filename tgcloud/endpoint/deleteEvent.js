import { db } from 'sdk';
import { events, reminders } from '../schema.js';
import { isAdmin } from '../lib/admin.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');

  const eventId = Number(input.id);
  if (!eventId) throw new Error('INVALID_INPUT');

  await db.delete(reminders).where({ event_id: eventId });
  await db.delete(events).where({ id: eventId });
  return { ok: true };
}