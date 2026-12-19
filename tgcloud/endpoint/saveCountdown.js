import { db } from 'sdk';
import { countdowns } from '../schema.js';
import { isAdmin } from '../lib/admin.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');

  if (!input || !input.title || !input.target_date || !input.chat_id) {
    throw new Error('INVALID_INPUT');
  }

  const patch = {
    chat_id: Number(input.chat_id),
    title: String(input.title),
    target_date: String(input.target_date),
    enabled: input.enabled ? 1 : 0,
  };

  if (input.id) {
    await db.update(countdowns, patch).where({ id: Number(input.id) });
    return { ok: true, id: Number(input.id) };
  }

  const res = await db.insert(countdowns, patch);
  return { ok: true, id: res.id || res.insertId || res };
}