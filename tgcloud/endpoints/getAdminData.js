import { db } from 'sdk';
import { chats, events, reminders, countdowns, rules } from '../schema.js';
import { isAdmin } from '../lib/admin.js';

export default async function (input, ctx) {
  const user = ctx.initData && ctx.initData.user;
  if (!user || !isAdmin(user.id)) throw new Error('FORBIDDEN');

  const allChats = await db.select(chats).all();
  const allEvents = await db.select(events).all();
  const allRems = await db.select(reminders).all();
  const allCountdowns = await db.select(countdowns).all();
  const allRules = await db.select(rules).all();

  const eventsWithRems = allEvents.map(e => ({
    ...e,
    reminders: allRems.filter(r => r.event_id === e.id),
  }));

  return {
    chats: allChats,
    events: eventsWithRems,
    countdowns: allCountdowns,
    rules: allRules,
  };
}