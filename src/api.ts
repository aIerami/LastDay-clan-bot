import type { Env, EventRow, MemberRow } from './types';
import { all, first, getSetting, run, setSetting, nowSec, DEFAULT_TZ } from './db';
import { validateInitData, parseAdminIds } from './auth';
import { getBot, makeTg, type Tg } from './telegram';
import { daysBetween, isDate, isTime, isValidTz, localParts, localToUtcMs } from './time';
import { getEvent, listEvents, saveEvent, deleteEvent, type EventInput } from './services/events';
import {
  addNote, deleteNote, getMember, listMembers, listNotes, memberLabel, onVacation, setBirthday, setDmReminders,
  setProfile, setVacation, upsertFromTg,
} from './services/members';
import { getOccurrence, occurrenceFor, refreshMessages, rsvpState, setAlways, setAttendanceAdmin, setRsvp, renderMessage, logMessage, deleteAtFor } from './services/occurrences';
import { upcoming } from './services/upcoming';
import { computeStats } from './services/stats';
import { pingSilent } from './services/tick';
import { createAnnouncement, deleteAnnouncement, getAnnouncement, labelsOf, markRead, pingUnread, readState } from './services/announcements';
import { deleteGoal, goalPct, listGoals, saveGoal } from './services/goals';
import { attendanceCsv, backupJson, membersCsv } from './services/exports';

interface Ctx {
  env: Env; db: D1Database; tg: Tg; nowMs: number; tz: string;
  userId: number; isAdmin: boolean; member: MemberRow | null; adminIds: number[];
}
type Input = Record<string, any>;
type Handler = (c: Ctx, i: Input) => Promise<unknown>;
type Access = 'member' | 'admin';

class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
const bad = (m = 'INVALID_INPUT') => new ApiError(400, m);

const int = (v: unknown): number => { const n = Number(v); if (!Number.isInteger(n)) throw bad(); return n; };
const str = (v: unknown, max = 200): string => String(v ?? '').slice(0, max);

const publicMember = (m: MemberRow, admin: boolean) => ({
  user_id: m.user_id, label: memberLabel(m), username: m.username, display_name: m.display_name,
  game_nick: m.game_nick, position: m.position,
  birthday: m.birthday, birthday_public: !!m.birthday_public,
  vacation_until: m.vacation_until, dm_reminders: !!m.dm_reminders, dm_open: !!m.dm_open, is_active: !!m.is_active,
  ...(admin ? { joined_at: m.joined_at, joined_on: m.joined_on } : {}),
});

async function occView(c: Ctx, u: { ev: EventRow; occ: { id: number; date: string; starts_at: number } }, uid: number) {
  const st = await rsvpState(c.db, u.occ as any);
  const always = !!(await first(c.db, 'SELECT 1 AS x FROM auto_going WHERE event_id = ? AND user_id = ?', u.ev.id, uid));
  return {
    occurrence_id: u.occ.id, event_id: u.ev.id, title: u.ev.title, text: u.ev.text,
    date: u.occ.date, time: u.ev.schedule_time, starts_at: u.occ.starts_at,
    recurring: u.ev.schedule_type !== 'once',
    my: st.vote.get(uid) ?? 'none', always,
    going: st.going.length, not_going: st.notGoing.length, silent: st.silent.length, present: st.present.length,
  };
}

const handlers: Record<string, { access: Access; fn: Handler }> = {
  // ---------- игрок ----------
  playerHome: {
    access: 'member',
    fn: async c => {
      const list = await upcoming(c.db, c.tz, c.nowMs, 7);
      return { now: nowSec(c.nowMs), events: await Promise.all(list.map(u => occView(c, u, c.userId))) };
    },
  },
  setRsvp: {
    access: 'member',
    fn: async (c, i) => {
      const occ = await getOccurrence(c.db, int(i.occurrence_id));
      if (!occ || occ.status === 'closed') throw new ApiError(404, 'NOT_FOUND');
      if (!['going', 'not_going'].includes(i.status)) throw bad();
      await setRsvp(c.db, occ.id, c.userId, i.status);
      const ev = await getEvent(c.db, occ.event_id);
      if (ev) await refreshMessages(c.db, c.tg, ev, occ, c.tz, nowSec(c.nowMs));
      return { ok: true };
    },
  },
  setAlways: { access: 'member', fn: async (c, i) => { await setAlways(c.db, int(i.event_id), c.userId, !!i.on); return { ok: true }; } },
  setVacation: {
    access: 'member',
    fn: async (c, i) => {
      const until = i.until ? String(i.until) : null;
      try { await setVacation(c.db, c.userId, until); } catch { throw bad(); }
      return { ok: true };
    },
  },
  // День рождения: владелец профиля меняет свой…
  setBirthday: {
    access: 'member',
    fn: async (c, i) => { try { await setBirthday(c.db, c.userId, i.birthday ? String(i.birthday) : null, !!i.public); } catch { throw bad('BAD_BIRTHDAY'); } return { ok: true }; },
  },
  setDm: { access: 'member', fn: async (c, i) => { await setDmReminders(c.db, c.userId, !!i.on); return { ok: true }; } },

  // Что видит любой участник на вкладке «Клан»: правила и ближайшие дни рождения (только те, что игроки разрешили показывать)
  clanInfo: {
    access: 'member',
    fn: async c => {
      const today = localParts(c.nowMs, c.tz).date;
      const year = Number(today.slice(0, 4));
      const rows = await all<MemberRow>(c.db, 'SELECT * FROM members WHERE is_active = 1 AND birthday_public = 1 AND birthday IS NOT NULL');
      const birthdays = rows.map(m => {
        let [mo, d] = m.birthday!.split('-').map(Number);
        const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
        const mk = (y: number) => `${y}-${String(mo).padStart(2, '0')}-${String(mo === 2 && d === 29 && !leap(y) ? 28 : d).padStart(2, '0')}`;
        let next = mk(year);
        if (next < today) next = mk(year + 1);
        return { label: memberLabel(m), birthday: m.birthday, date: next, in_days: daysBetween(today, next) };
      }).filter(b => b.in_days <= 30).sort((a, b) => a.in_days - b.in_days);
      const anns = await all<{ id: number; text: string; sent_at: number; pin: number }>(c.db,
        "SELECT id, text, sent_at, pin FROM announcements WHERE status = 'sent' AND sent_at >= ? ORDER BY pin DESC, sent_at DESC LIMIT 10", nowSec(c.nowMs) - 30 * 86400);
      const mine = new Set((await all<{ announcement_id: number }>(c.db, 'SELECT announcement_id FROM announcement_reads WHERE user_id = ?', c.userId)).map(r => r.announcement_id));
      const goals = (await listGoals(c.db)).map(g => ({ id: g.id, title: g.title, current: g.current, target: g.target, unit: g.unit, deadline: g.deadline, pct: goalPct(g) }));
      return { rules_text: await getSetting(c.db, 'rules_text'), birthdays, goals, announcements: anns.map(a => ({ id: a.id, text: a.text, sent_at: a.sent_at, pin: !!a.pin, read: mine.has(a.id) })) };
    },
  },

  ackAnnouncement: {
    access: 'member',
    fn: async (c, i) => { if (!(await markRead(c.db, c.tg, int(i.id), c.userId, c.nowMs))) throw new ApiError(404, 'NOT_FOUND'); return { ok: true }; },
  },

  // ---------- админ: объявления, цели, выгрузка ----------
  listAnnouncements: {
    access: 'admin',
    fn: async c => {
      const total = (await first<{ n: number }>(c.db, 'SELECT COUNT(*) AS n FROM members WHERE is_active = 1'))!.n;
      const rows = await all<any>(c.db,
        `SELECT a.id, a.text, a.pin, a.status, a.publish_at, a.sent_at,
          (SELECT COUNT(*) FROM announcement_reads r JOIN members m ON m.user_id = r.user_id AND m.is_active = 1 WHERE r.announcement_id = a.id) AS read
         FROM announcements a ORDER BY (a.status = 'scheduled') DESC, COALESCE(a.sent_at, a.publish_at, a.created_at) DESC LIMIT 50`);
      return { total, announcements: rows.map(r => ({ ...r, pin: !!r.pin })) };
    },
  },
  saveAnnouncement: {
    access: 'admin',
    fn: async (c, i) => {
      let publishAt: number | null = null;
      if (i.publish_date) {
        if (!isDate(i.publish_date) || !isTime(i.publish_time)) throw bad('BAD_DATE');
        publishAt = Math.floor(localToUtcMs(i.publish_date, i.publish_time, c.tz) / 1000);
      }
      if (!Number(await getSetting(c.db, 'clan_chat_id', '0'))) throw bad('NO_CLAN_CHAT');
      return { ok: true, id: await createAnnouncement(c.db, c.tg, c.nowMs, { text: str(i.text, 3000), pin: !!i.pin, publish_at: publishAt }) };
    },
  },
  announcementDetail: {
    access: 'admin',
    fn: async (c, i) => {
      const a = await getAnnouncement(c.db, int(i.id));
      if (!a) throw new ApiError(404, 'NOT_FOUND');
      const st = await readState(c.db, a.id);
      return { announcement: { id: a.id, text: a.text, pin: !!a.pin, status: a.status, publish_at: a.publish_at, sent_at: a.sent_at }, read: labelsOf(st.read), unread: labelsOf(st.unread) };
    },
  },
  pingUnread: {
    access: 'admin',
    fn: async (c, i) => {
      const a = await getAnnouncement(c.db, int(i.id));
      if (!a) throw new ApiError(404, 'NOT_FOUND');
      return { ok: true, pinged: await pingUnread(c.db, c.tg, a, c.nowMs) };
    },
  },
  deleteAnnouncement: { access: 'admin', fn: async (c, i) => { await deleteAnnouncement(c.db, c.tg, int(i.id)); return { ok: true }; } },
  listGoals: { access: 'admin', fn: async c => ({ goals: (await listGoals(c.db)).map(g => ({ ...g, pct: goalPct(g) })) }) },
  saveGoal: {
    access: 'admin',
    fn: async (c, i) => ({ ok: true, id: await saveGoal(c.db, { id: i.id ? int(i.id) : undefined, title: str(i.title, 80), current: Number(i.current), target: Number(i.target), unit: str(i.unit, 16), deadline: i.deadline ? String(i.deadline) : null }) }),
  },
  deleteGoal: { access: 'admin', fn: async (c, i) => { await deleteGoal(c.db, int(i.id)); return { ok: true }; } },
  // Файл уходит админу в личку с ботом: в окне Mini App скачивание работает нестабильно
  exportData: {
    access: 'admin',
    fn: async (c, i) => {
      const stamp = localParts(c.nowMs, c.tz).date;
      let name: string, body: string, caption: string;
      if (i.kind === 'members') { name = `clan-members-${stamp}.csv`; body = await membersCsv(c.db); caption = 'Список участников'; }
      else if (i.kind === 'attendance') { const d = [7, 30, 90, 365].includes(Number(i.days)) ? Number(i.days) : 30; name = `clan-attendance-${d}d-${stamp}.csv`; body = await attendanceCsv(c.db, c.tz, c.nowMs, d); caption = `Явка за ${d} дн.`; }
      else if (i.kind === 'backup') { name = `clan-backup-${stamp}.json`; body = await backupJson(c.db); caption = 'Резервная копия данных клана'; }
      else throw bad();
      try { await c.tg.sendDocument(c.userId, name, body, caption); } catch { throw bad('DM_CLOSED'); }
      return { ok: true };
    },
  },

  // ---------- админ: события ----------
  adminDashboard: {
    access: 'admin',
    fn: async c => {
      const nowS = nowSec(c.nowMs);
      const list = await upcoming(c.db, c.tz, c.nowMs, 7);
      const events = await Promise.all(list.slice(0, 6).map(u => occView(c, u, c.userId)));
      const stats = await computeStats(c.db, c.tz, c.nowMs, 7);
      return { now: nowS, events, week: { teamPct: stats.teamPct, prev: stats.prevTeamPct }, atRisk: stats.atRisk.length };
    },
  },
  listEvents: {
    access: 'admin',
    fn: async c => ({ events: await listEvents(c.db), tz: c.tz, clan_chat_id: Number(await getSetting(c.db, 'clan_chat_id', '0')), thread_id: Number(await getSetting(c.db, 'clan_thread_id', '0')) }),
  },
  saveEvent: {
    access: 'admin',
    fn: async (c, i) => {
      const chatId = i.chat_id ? int(i.chat_id) : Number(await getSetting(c.db, 'clan_chat_id', '0'));
      if (!chatId) throw bad('NO_CLAN_CHAT');
      const input: EventInput = {
        id: i.id ? int(i.id) : undefined, chat_id: chatId,
        thread_id: i.thread_id === undefined ? (Number(await getSetting(c.db, 'clan_thread_id', '0')) || null) : (i.thread_id ? int(i.thread_id) : null),
        title: str(i.title, 80), text: str(i.text, 1000), schedule_type: i.schedule_type,
        schedule_days: Array.isArray(i.schedule_days) ? i.schedule_days.map(Number) : [], schedule_time: str(i.schedule_time, 5),
        once_date: i.once_date ?? null, enabled: i.enabled !== false,
        autodelete_minutes: i.autodelete_minutes === undefined ? undefined : i.autodelete_minutes === null ? 0 : int(i.autodelete_minutes),
        track_attendance: i.track_attendance !== false,
        reminders: Array.isArray(i.reminders) ? i.reminders : undefined,
      };
      return { ok: true, id: await saveEvent(c.db, input) };
    },
  },
  setEventEnabled: {
    access: 'admin',
    fn: async (c, i) => {
      const r = await run(c.db, 'UPDATE events SET enabled = ?, updated_at = ? WHERE id = ?', i.enabled ? 1 : 0, nowSec(c.nowMs), int(i.id));
      if (!r.changes) throw new ApiError(404, 'NOT_FOUND');
      return { ok: true };
    },
  },
  deleteEvent: { access: 'admin', fn: async (c, i) => { await deleteEvent(c.db, int(i.id)); return { ok: true }; } },
  sendEventNow: {
    access: 'admin',
    fn: async (c, i) => {
      const ev = await getEvent(c.db, int(i.id));
      if (!ev) throw new ApiError(404, 'NOT_FOUND');
      const date = localParts(c.nowMs, c.tz).date;
      const occ = await occurrenceFor(c.db, ev, date, c.tz);
      const st = await rsvpState(c.db, occ);
      const r = renderMessage(ev, occ, st, { tz: c.tz, nowS: nowSec(c.nowMs), minutesBefore: Math.max(0, Math.round((occ.starts_at - nowSec(c.nowMs)) / 60)) });
      const id = await c.tg.send(ev.chat_id, r.text, { thread_id: ev.thread_id, reply_markup: r.markup });
      await logMessage(c.db, { chat_id: ev.chat_id, message_id: id, kind: 'rsvp', occurrence_id: occ.id, minutes_before: Math.max(0, Math.round((occ.starts_at - nowSec(c.nowMs)) / 60)), delete_at: deleteAtFor(ev, occ) });
      return { ok: true };
    },
  },
  pingSilent: {
    access: 'admin',
    fn: async (c, i) => {
      const occ = await getOccurrence(c.db, int(i.occurrence_id));
      const ev = occ && (await getEvent(c.db, occ.event_id));
      if (!occ || !ev) throw new ApiError(404, 'NOT_FOUND');
      return { ok: true, pinged: await pingSilent({ db: c.db, tg: c.tg, adminIds: c.adminIds, nowMs: c.nowMs, tz: c.tz }, c.tz, ev, occ) };
    },
  },
  occurrenceDetail: {
    access: 'admin',
    fn: async (c, i) => {
      const occ = await getOccurrence(c.db, int(i.occurrence_id));
      if (!occ) throw new ApiError(404, 'NOT_FOUND');
      const st = await rsvpState(c.db, occ);
      const pres = new Set(st.present.map(m => m.user_id));
      const row = (m: MemberRow) => ({ user_id: m.user_id, label: memberLabel(m), present: pres.has(m.user_id) });
      const ev = await getEvent(c.db, occ.event_id);
      return { occurrence: occ, event: ev ? { id: ev.id, title: ev.title, time: ev.schedule_time } : null, going: st.going.map(row), not_going: st.notGoing.map(row), silent: st.silent.map(row), present: st.present.map(row) };
    },
  },
  setAttendance: {
    access: 'admin',
    fn: async (c, i) => {
      const occ = await getOccurrence(c.db, int(i.occurrence_id));
      if (!occ) throw new ApiError(404, 'NOT_FOUND');
      await setAttendanceAdmin(c.db, occ.id, int(i.user_id), !!i.attended);
      // для уже закрытого события человек должен быть в снимке «ожидались»
      if (occ.status === 'closed') await run(c.db, 'INSERT OR IGNORE INTO expected (occurrence_id, user_id) VALUES (?, ?)', occ.id, int(i.user_id));
      return { ok: true };
    },
  },

  // ---------- админ: игроки ----------
  listMembers: {
    access: 'admin',
    fn: async c => {
      const today = localParts(c.nowMs, c.tz).date;
      const stats = await computeStats(c.db, c.tz, c.nowMs, 30);
      const by = new Map(stats.members.map(s => [s.user_id, s]));
      const ms = await listMembers(c.db, false);
      return {
        members: ms.map(m => ({ ...publicMember(m, true), on_vacation: onVacation(m, today), pct: by.get(m.user_id)?.pct ?? null, miss_streak: by.get(m.user_id)?.missStreak ?? 0, at_risk: stats.atRisk.some(s => s.user_id === m.user_id) })),
      };
    },
  },
  getMember: {
    access: 'admin',
    fn: async (c, i) => {
      const m = await getMember(c.db, int(i.user_id));
      if (!m) throw new ApiError(404, 'NOT_FOUND');
      const stats = await computeStats(c.db, c.tz, c.nowMs, 30);
      const s = stats.members.find(x => x.user_id === m.user_id) ?? null;
      const recent = await all(c.db,
        `SELECT o.id AS occurrence_id, o.date, COALESCE(a.attended, 0) AS attended FROM expected x JOIN occurrences o ON o.id = x.occurrence_id
         LEFT JOIN attendance a ON a.occurrence_id = o.id AND a.user_id = x.user_id WHERE x.user_id = ? ORDER BY o.starts_at DESC LIMIT 10`, m.user_id);
      return { member: publicMember(m, true), stats: s, recent, notes: await listNotes(c.db, m.user_id) };
    },
  },
  // Ник и должность — только админ. День рождения — и админ, и владелец (см. setBirthday).
  saveMember: {
    access: 'admin',
    fn: async (c, i) => {
      const uid = int(i.user_id);
      if (!(await getMember(c.db, uid))) throw new ApiError(404, 'NOT_FOUND');
      await setProfile(c.db, uid, {
        joined_on: i.joined_on === undefined ? undefined : (i.joined_on ? String(i.joined_on) : null),
        game_nick: i.game_nick === undefined ? undefined : str(i.game_nick, 40),
        position: i.position === undefined ? undefined : str(i.position, 40),
        is_active: i.is_active === undefined ? undefined : !!i.is_active,
      });
      if (i.birthday !== undefined) {
        const cur = await getMember(c.db, uid);
        try { await setBirthday(c.db, uid, i.birthday ? String(i.birthday) : null, i.birthday_public === undefined ? !!cur!.birthday_public : !!i.birthday_public); } catch { throw bad('BAD_BIRTHDAY'); }
      }
      return { ok: true };
    },
  },
  addNote: {
    access: 'admin',
    fn: async (c, i) => { if (!['note', 'warning'].includes(i.kind)) throw bad(); await addNote(c.db, int(i.user_id), i.kind, str(i.text, 500)); return { ok: true }; },
  },
  deleteNote: { access: 'admin', fn: async (c, i) => { await deleteNote(c.db, int(i.id)); return { ok: true }; } },
  stats: { access: 'admin', fn: async (c, i) => computeStats(c.db, c.tz, c.nowMs, [7, 30, 90, 365].includes(Number(i.days)) ? Number(i.days) : 30) },

  // ---------- админ: настройки ----------
  getSettings: {
    access: 'admin',
    fn: async c => ({
      tz: c.tz, quiet_start: await getSetting(c.db, 'quiet_start', '23:00'), quiet_end: await getSetting(c.db, 'quiet_end', '08:00'),
      clan_chat_id: Number(await getSetting(c.db, 'clan_chat_id', '0')), rules_text: await getSetting(c.db, 'rules_text'),
      thread_id: Number(await getSetting(c.db, 'clan_thread_id', '0')),
      welcome_enabled: (await getSetting(c.db, 'welcome_enabled', '0')) === '1', welcome_text: await getSetting(c.db, 'welcome_text'),
      weekly_report: (await getSetting(c.db, 'weekly_report', '1')) !== '0', anniversaries: (await getSetting(c.db, 'anniversaries', '0')) === '1',
    }),
  },
  saveSettings: {
    access: 'admin',
    fn: async (c, i) => {
      if (i.tz !== undefined) { if (!isValidTz(String(i.tz))) throw bad('BAD_TZ'); await setSetting(c.db, 'tz', String(i.tz)); }
      for (const k of ['quiet_start', 'quiet_end']) if (i[k] !== undefined) { if (!isTime(i[k])) throw bad(); await setSetting(c.db, k, i[k]); }
      if (i.thread_id !== undefined) { const t = Number(i.thread_id); if (!Number.isInteger(t) || t < 0) throw bad(); await setSetting(c.db, 'clan_thread_id', String(t)); }
      for (const k of ['welcome_enabled', 'weekly_report', 'anniversaries']) if (i[k] !== undefined) await setSetting(c.db, k, i[k] ? '1' : '0');
      if (i.welcome_text !== undefined) await setSetting(c.db, 'welcome_text', str(i.welcome_text, 500));
      if (i.rules_text !== undefined) await setSetting(c.db, 'rules_text', str(i.rules_text, 3500));
      return { ok: true };
    },
  },
};

/** me доступен любому, кто открыл приложение из Telegram: по нему клиент решает, какой интерфейс показать. */
async function me(c: Ctx) {
  const today = localParts(c.nowMs, c.tz).date;
  return {
    role: c.isAdmin ? 'admin' : c.member ? 'member' : 'guest',
    tz: c.tz, today, now: nowSec(c.nowMs),
    profile: c.member ? { ...publicMember(c.member, true), on_vacation: onVacation(c.member, today) } : null,
  };
}

export async function handleApi(request: Request, env: Env, name: string): Promise<Response> {
  const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  try {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    const auth = request.headers.get('Authorization') ?? '';
    const user = await validateInitData(auth.startsWith('Bearer ') ? auth.slice(7) : '', env.TELEGRAM_BOT_TOKEN);
    if (!user) return json({ error: 'UNAUTHORIZED' }, 401);

    const raw = await request.text();
    if (raw.length > 20_000) return json({ error: 'TOO_LARGE' }, 413);
    const input: Input = raw ? JSON.parse(raw) : {};

    const adminIds = parseAdminIds(env.ADMIN_IDS);
    const isAdmin = adminIds.includes(user.id);
    if (isAdmin) await upsertFromTg(env.DB, user); // админ всегда числится участником
    const member = await getMember(env.DB, user.id);
    const c: Ctx = {
      env, db: env.DB, tg: makeTg(getBot(env)), nowMs: Date.now(), tz: await getSetting(env.DB, 'tz', DEFAULT_TZ),
      userId: user.id, isAdmin, member, adminIds,
    };

    if (name === 'me') return json(await me(c));
    const h = handlers[name];
    if (!h) return json({ error: 'NOT_FOUND' }, 404);
    if (h.access === 'admin' && !isAdmin) return json({ error: 'FORBIDDEN' }, 403);
    if (h.access === 'member' && !member) return json({ error: 'FORBIDDEN' }, 403);
    return json(await h.fn(c, input));
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    if (e instanceof SyntaxError) return json({ error: 'INVALID_JSON' }, 400);
    // ожидаемые ошибки проверки данных из сервисов (INVALID_INPUT, BAD_DATE …)
    if (e instanceof Error && /^[A-Z_]+$/.test(e.message)) return json({ error: e.message }, e.message === 'NOT_FOUND' ? 404 : 400);
    console.error('api error', name, e instanceof Error ? e.message : e);
    return json({ error: 'INTERNAL' }, 500);
  }
}

// День рождения другого игрока может править только админ: saveMember (admin) → setBirthday.
export const API_NAMES = ['me', ...Object.keys(handlers)];
export { isDate };
