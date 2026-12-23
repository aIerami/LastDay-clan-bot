-- ClanBot v2. Старые таблицы прототипа удаляются (в них не было боевых данных).
DROP TABLE IF EXISTS tower_scores;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS countdowns;
DROP TABLE IF EXISTS rules;
DROP TABLE IF EXISTS attendance;
DROP TABLE IF EXISTS rsvp;
DROP TABLE IF EXISTS reminders;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS members;
DROP TABLE IF EXISTS chats;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE members (
  user_id INTEGER PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  game_nick TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',          -- «Должность», задаёт админ
  birthday TEXT,                              -- 'MM-DD'
  birthday_public INTEGER NOT NULL DEFAULT 0, -- поздравлять ли в чате
  vacation_until TEXT,                        -- 'YYYY-MM-DD' включительно
  dm_open INTEGER NOT NULL DEFAULT 0,         -- нажал /start в личке с ботом
  dm_reminders INTEGER NOT NULL DEFAULT 0,    -- хочет личные напоминания
  is_active INTEGER NOT NULL DEFAULT 1,
  joined_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'note',          -- note | warning
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notes_user ON notes(user_id);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  thread_id INTEGER,                          -- топик форума, если есть
  title TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  schedule_type TEXT NOT NULL,                -- daily | weekdays | weekends | weekly | once
  schedule_days TEXT NOT NULL DEFAULT '[]',   -- JSON [1..7], 1 = Пн
  schedule_time TEXT NOT NULL,                -- 'HH:MM' по часовому поясу клана
  once_date TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  autodelete_minutes INTEGER,                 -- NULL = не стирать
  track_attendance INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL,
  minutes_before INTEGER NOT NULL,            -- 0 = в момент начала
  text_override TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  UNIQUE (event_id, minutes_before)
);

CREATE TABLE occurrences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL,
  date TEXT NOT NULL,                         -- 'YYYY-MM-DD' (локальная дата)
  starts_at INTEGER NOT NULL,                 -- unix, секунды
  status TEXT NOT NULL DEFAULT 'open',        -- open | closed
  closed_at INTEGER,
  UNIQUE (event_id, date)
);
CREATE INDEX idx_occ_status_start ON occurrences(status, starts_at);

CREATE TABLE reminder_sends (
  occurrence_id INTEGER NOT NULL,
  minutes_before INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (occurrence_id, minutes_before)
);

CREATE TABLE rsvp (
  occurrence_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL,                       -- going | not_going
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (occurrence_id, user_id)
);

CREATE TABLE attendance (
  occurrence_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  attended INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'self',        -- self | admin
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (occurrence_id, user_id)
);

-- Кто «должен был» прийти: снимок на момент закрытия события (без людей в отпуске)
CREATE TABLE expected (
  occurrence_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (occurrence_id, user_id)
);

CREATE TABLE auto_going (
  event_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE message_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                         -- rsvp | dm | ping | other
  occurrence_id INTEGER,
  minutes_before INTEGER,
  delete_at INTEGER,                          -- unix, секунды; NULL = не стирать
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_msg_delete ON message_log(delete_at) WHERE deleted_at IS NULL AND delete_at IS NOT NULL;
CREATE INDEX idx_msg_occ ON message_log(occurrence_id, kind);

-- Защита от повторной доставки одного и того же апдейта Telegram
CREATE TABLE processed_updates (
  update_id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL
);
