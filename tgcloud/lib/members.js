import { db } from 'sdk';
import { members } from '../schema.js';

export async function registerMember(userId, username) {
  const existing = await db.select(members).where({ user_id: userId }).first();
  if (existing) {
    if (username && username !== existing.username) {
      await db.update(members, { username }).where({ id: existing.id });
    }
    return existing;
  }
  await db.insert(members, { user_id: userId, username: username || '', last_going: 0 });
}

export async function markGoing(userId, username) {
  await registerMember(userId, username);
  const now = Math.floor(Date.now() / 1000);
  await db.update(members, { last_going: now }).where({ user_id: userId });
}

export async function getInactiveMembers(days) {
  const threshold = Math.floor(Date.now() / 1000) - days * 86400;
  const all = await db.select(members).all();
  return all.filter(m => m.last_going > 0 && m.last_going < threshold);
}