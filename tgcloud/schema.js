import { table, integer, text } from 'sdk/db';

// Известные чаты (заполняется из message handler)
export const chats = table('chats', {
  id: integer('id').primaryKey(),
  chat_id: integer('chat_id'),
  title: text('title'),
  tz_offset: integer('tz_offset').default(6),
  thread_id: integer('thread_id'),         // ID темы форума (message_thread_id), null = общий поток
  created_at: integer('created_at'),
});

// События (одно событие = один график)
export const events = table('events', {
  id: integer('id').primaryKey(),
  chat_id: integer('chat_id'),
  title: text('title'),
  text: text('text'),
  schedule_type: text('schedule_type'),      // daily|weekdays|weekends|weekly|once|range
  schedule_days: text('schedule_days'),      // JSON [1..7], 1=Пн
  schedule_time: text('schedule_time'),      // "HH:MM" UTC+6
  once_date: text('once_date'),              // "YYYY-MM-DD"
  start_date: text('start_date'),            // "YYYY-MM-DD" — для range (и опционально для других)
  end_date: text('end_date'),                // "YYYY-MM-DD" — для range (и опционально для других)
  enabled: integer('enabled').default(1),
  created_at: integer('created_at'),
});

// Напоминания-смещения к событию (за N минут до)
export const reminders = table('reminders', {
  id: integer('id').primaryKey(),
  event_id: integer('event_id'),
  minutes_before: integer('minutes_before').default(0),
  text_override: text('text_override'),
  enabled: integer('enabled').default(1),
  last_sent_key: text('last_sent_key'),      // "<date>_<time>_<offset>"
});

// Голоса RSVP (по конкретному вхождению события)
export const rsvp = table('rsvp', {
  id: integer('id').primaryKey(),
  event_id: integer('event_id'),
  occurrence_date: text('occurrence_date'),  // "YYYY-MM-DD"
  user_id: integer('user_id'),
  status: text('status'),                    // going | not_going
  created_at: integer('created_at'),
});

export const attendance = table('attendance', {
  id: integer('id').primaryKey(),
  event_id: integer('event_id'),
  occurrence_date: text('occurrence_date'),
  user_id: integer('user_id'),
  confirmed: integer('confirmed').default(0),
  attended: integer('attended').default(0),
});

export const members = table('members', {
  id: integer('id').primaryKey(),
  user_id: integer('user_id'),
  username: text('username'),
  last_going: integer('last_going').default(0),
});

export const rules = table('rules', {
  id: integer('id').primaryKey(),
  chat_id: integer('chat_id'),
  text: text('text'),
  updated_at: integer('updated_at'),
});

export const countdowns = table('countdowns', {
  id: integer('id').primaryKey(),
  chat_id: integer('chat_id'),
  title: text('title'),
  target_date: text('target_date'),          // "YYYY-MM-DD"
  enabled: integer('enabled').default(1),
});

export const roles = table('roles', {
  id: integer('id').primaryKey(),
  user_id: integer('user_id'),
  role: text('role'),
});

export const tower_scores = table('tower_scores', {
  id: integer('id').primaryKey(),
  user_id: integer('user_id'),
  score: integer('score').default(0),
  created_at: integer('created_at'),
});