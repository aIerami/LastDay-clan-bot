import { all } from '../db';
import type { MemberRow } from '../types';
import { addDays, isoDowOf, localParts } from '../time';
import { memberLabel } from './members';

interface Row { occurrence_id: number; starts_at: number; event_id: number; user_id: number; attended: number }

export interface MemberStat { user_id: number; label: string; total: number; attended: number; pct: number; missStreak: number }
export interface Stats {
  days: number;
  teamPct: number | null; prevTeamPct: number | null;
  weekly: { week: string; pct: number }[];
  members: MemberStat[];
  atRisk: MemberStat[];
  heatmap: { dow: number; time: string; pct: number; n: number }[];
  bestSlot: { dow: number; time: string; avgPresent: number } | null;
}

const pctOf = (a: number, t: number) => (t ? Math.round((a / t) * 100) : 0);

export async function computeStats(db: D1Database, tz: string, nowMs: number, days: number): Promise<Stats> {
  const sinceS = Math.floor(nowMs / 1000) - days * 2 * 86400; // двойное окно: текущий период + предыдущий для сравнения
  const rows = await all<Row>(db,
    `SELECT o.id AS occurrence_id, o.starts_at, o.event_id, x.user_id, COALESCE(a.attended, 0) AS attended
     FROM occurrences o
     JOIN expected x ON x.occurrence_id = o.id
     LEFT JOIN attendance a ON a.occurrence_id = o.id AND a.user_id = x.user_id
     WHERE o.status = 'closed' AND o.starts_at >= ?
     ORDER BY o.starts_at`, sinceS);
  const members = new Map((await all<MemberRow>(db, 'SELECT * FROM members WHERE is_active = 1')).map(m => [m.user_id, m] as const));

  const cutoff = Math.floor(nowMs / 1000) - days * 86400;
  const cur = rows.filter(r => r.starts_at >= cutoff);
  const prev = rows.filter(r => r.starts_at < cutoff);

  // по участникам (текущий период)
  const byUser = new Map<number, Row[]>();
  for (const r of cur) { if (!members.has(r.user_id)) continue; (byUser.get(r.user_id) ?? byUser.set(r.user_id, []).get(r.user_id)!).push(r); }
  const stats: MemberStat[] = [];
  for (const [uid, list] of byUser) {
    const attended = list.filter(r => r.attended).length;
    let streak = 0;
    for (let i = list.length - 1; i >= 0 && !list[i].attended; i--) streak++;
    stats.push({ user_id: uid, label: memberLabel(members.get(uid)!), total: list.length, attended, pct: pctOf(attended, list.length), missStreak: streak });
  }
  stats.sort((a, b) => b.pct - a.pct || a.label.localeCompare(b.label));
  const atRisk = stats.filter(s => s.missStreak >= 3 || (s.total >= 4 && s.pct < 50)).sort((a, b) => b.missStreak - a.missStreak);

  const team = (list: Row[]) => (list.length ? pctOf(list.filter(r => r.attended).length, list.length) : null);

  // по неделям (последние 8, неделя начинается в понедельник)
  const weekStart = (startsAt: number) => {
    const d = localParts(startsAt * 1000, tz).date;
    return addDays(d, 1 - isoDowOf(d));
  };
  const buckets = new Map<string, { a: number; t: number }>();
  for (const r of rows) {
    const k = weekStart(r.starts_at);
    const b = buckets.get(k) ?? buckets.set(k, { a: 0, t: 0 }).get(k)!;
    b.t++; if (r.attended) b.a++;
  }
  const weekly = [...buckets.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).slice(-8).map(([week, b]) => ({ week, pct: pctOf(b.a, b.t) }));

  // «лучшее время»: средняя явка по (день недели, время начала)
  const slot = new Map<string, { dow: number; time: string; occ: Map<number, { a: number; t: number }> }>();
  for (const r of rows) {
    const lp = localParts(r.starts_at * 1000, tz);
    const key = `${lp.isoDow}|${lp.time}`;
    const s = slot.get(key) ?? slot.set(key, { dow: lp.isoDow, time: lp.time, occ: new Map() }).get(key)!;
    const o = s.occ.get(r.occurrence_id) ?? s.occ.set(r.occurrence_id, { a: 0, t: 0 }).get(r.occurrence_id)!;
    o.t++; if (r.attended) o.a++;
  }
  const heatmap = [...slot.values()].map(s => {
    const occs = [...s.occ.values()];
    return { dow: s.dow, time: s.time, n: occs.length, pct: pctOf(occs.reduce((x, o) => x + o.a, 0), occs.reduce((x, o) => x + o.t, 0)), avgPresent: occs.reduce((x, o) => x + o.a, 0) / occs.length };
  });
  const best = heatmap.filter(h => h.n >= 2).sort((a, b) => b.pct - a.pct)[0];

  return {
    days, teamPct: team(cur), prevTeamPct: team(prev), weekly, members: stats, atRisk,
    heatmap: heatmap.map(({ dow, time, pct, n }) => ({ dow, time, pct, n })),
    bestSlot: best ? { dow: best.dow, time: best.time, avgPresent: Math.round(best.avgPresent) } : null,
  };
}
