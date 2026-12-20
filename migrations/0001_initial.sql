CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER,
  title TEXT,
  tz_offset INTEGER DEFAULT 6,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER,
  title TEXT,
  text TEXT,
  schedule_type TEXT,
  schedule_days TEXT,
  schedule_time TEXT,
  once_date TEXT,
  enabled INTEGER DEFAULT 1,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER,
  minutes_before INTEGER DEFAULT 0,
  text_override TEXT,
  enabled INTEGER DEFAULT 1,
  last_sent_key TEXT
);

CREATE TABLE IF NOT EXISTS rsvp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER,
  occurrence_date TEXT,
  user_id INTEGER,
  status TEXT,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER,
  occurrence_date TEXT,
  user_id INTEGER,
  confirmed INTEGER DEFAULT 0,
  attended INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  last_going INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER,
  text TEXT,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS countdowns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER,
  title TEXT,
  target_date TEXT,
  enabled INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  role TEXT
);

CREATE TABLE IF NOT EXISTS tower_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  score INTEGER DEFAULT 0,
  created_at INTEGER
);