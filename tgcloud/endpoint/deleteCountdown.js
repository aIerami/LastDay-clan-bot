import { db } from 'sdk';
import { countdowns } from '../schema.js';
import { isAdmin } from '../lib/admin.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');

  const id = Number(input.id);
  if (!id) throw new Error('INVALID_INPUT');

  await db.delete(countdowns).where({ id });
  return { ok: true };
}