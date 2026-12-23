export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  TELEGRAM_BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  ADMIN_IDS: string;
  WEBAPP_URL: string;
}

export interface MemberRow {
  user_id: number;
  username: string;
  display_name: string;
  game_nick: string;
  position: string;
  birthday: string | null;
  birthday_public: number;
  vacation_until: string | null;
  dm_open: number;
  dm_reminders: number;
  is_active: number;
  joined_at: number;
  joined_on: string | null;
  updated_at: number;
}

export type ScheduleType = 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'once';

export interface EventRow {
  id: number;
  chat_id: number;
  thread_id: number | null;
  title: string;
  text: string;
  schedule_type: ScheduleType;
  schedule_days: string;
  schedule_time: string;
  once_date: string | null;
  enabled: number;
  autodelete_minutes: number | null;
  track_attendance: number;
  created_at: number;
  updated_at: number;
}

export interface ReminderRow {
  id: number;
  event_id: number;
  minutes_before: number;
  text_override: string;
  enabled: number;
}

export interface OccurrenceRow {
  id: number;
  event_id: number;
  date: string;
  starts_at: number;
  status: 'open' | 'closed';
  closed_at: number | null;
}

export interface AnnouncementRow {
  id: number; text: string; pin: number; publish_at: number | null; status: 'scheduled' | 'sent';
  chat_id: number | null; thread_id: number | null; message_id: number | null; sent_at: number | null; created_at: number;
}
export interface GoalRow { id: number; title: string; current: number; target: number; unit: string; deadline: string | null; created_at: number; updated_at: number }
