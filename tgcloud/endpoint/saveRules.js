import { db } from 'sdk';
import { rules } from '../schema.js';
import { isAdmin } from '../lib/admin.js';
import { nowUnix } from '../lib/dates.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');

  const chatId = Number(input.chat_id);
  const text = String(input.text || '');
  if (!chatId) throw new Error('INVALID_INPUT');

  const existing = await db.select(rules).where({ chat_id: chatId }).first();

  if (existing) {
    await db.update(rules, { text, updated_at: nowUnix() }).where({ id: existing.id });
  } else {
    await db.insert(rules, { chat_id: chatId, text, updated_at: nowUnix() });
  }

  return { ok: true };
}