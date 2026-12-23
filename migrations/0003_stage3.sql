-- Этап 3: объявления, цели клана, годовщины.
ALTER TABLE members ADD COLUMN joined_on TEXT;        -- 'YYYY-MM-DD', дата вступления в клан (задаёт админ)

CREATE TABLE announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  pin INTEGER NOT NULL DEFAULT 0,
  publish_at INTEGER,                         -- unix; NULL = сразу
  status TEXT NOT NULL DEFAULT 'scheduled',   -- scheduled | sent
  chat_id INTEGER,
  thread_id INTEGER,
  message_id INTEGER,
  sent_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ann_status ON announcements(status, publish_at);

CREATE TABLE announcement_reads (
  announcement_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  current REAL NOT NULL DEFAULT 0,
  target REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  deadline TEXT,                              -- 'YYYY-MM-DD'
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
