-- Миграция 0003: тема форума (message_thread_id) для каждого чата.
-- ВНИМАНИЕ: SQLite не поддерживает ADD COLUMN IF NOT EXISTS — не запускать дважды.
ALTER TABLE chats ADD COLUMN thread_id INTEGER;