import { db } from 'sdk';
import { rsvp } from '../schema.js';

export async function getRsvpCounts(eventId, occurrenceDate) {
  const rows = await db.select(rsvp)
    .where({ event_id: eventId, occurrence_date: occurrenceDate })
    .all();

  const lastVote = {};
  for (const r of rows) {
    if (!lastVote[r.user_id] || r.created_at > lastVote[r.user_id].created_at) {
      lastVote[r.user_id] = r;
    }
  }

  let going = 0, notGoing = 0;
  for (const uid in lastVote) {
    if (lastVote[uid].status === 'going') going++;
    else if (lastVote[uid].status === 'not_going') notGoing++;
  }
  return { going, notGoing };
}

export async function setRsvp(eventId, occurrenceDate, userId, status) {
  const existing = await db.select(rsvp)
    .where({ event_id: eventId, occurrence_date: occurrenceDate, user_id: userId })
    .first();

  const now = Math.floor(Date.now() / 1000);

  if (existing) {
    await db.update(rsvp, { status, created_at: now }).where({ id: existing.id });
  } else {
    await db.insert(rsvp, {
      event_id: eventId,
      occurrence_date: occurrenceDate,
      user_id: userId,
      status,
      created_at: now,
    });
  }
}