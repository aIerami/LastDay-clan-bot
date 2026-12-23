import { getSetting, setSetting } from '../db';
import { localParts, dowShort } from '../time';
import { computeStats } from './stats';
import type { TickCtx } from './tick';

export async function buildWeeklyReport(db: D1Database, tz: string, nowMs: number): Promise<string | null> {
  const s = await computeStats(db, tz, nowMs, 7);
  if (s.teamPct == null) return null;
  const delta = s.prevTeamPct != null ? s.teamPct - s.prevTeamPct : null;
  const lines = [`📊 <b>Итоги недели</b>`, `Явка команды: <b>${s.teamPct}%</b>${delta != null ? ` (${delta >= 0 ? '+' : '−'}${Math.abs(delta)} п.п. к прошлой неделе)` : ''}`];
  const best = [...s.members].filter(m => m.total >= 2).sort((a, b) => b.pct - a.pct || b.attended - a.attended).slice(0, 3);
  if (best.length) lines.push(`Самые активные: ${best.map(m => `${esc(m.label)} ${m.pct}%`).join(', ')}`);
  if (s.atRisk.length) lines.push(`⚠️ Под риском: ${s.atRisk.slice(0, 8).map(m => `${esc(m.label)} (${m.missStreak} пропуска подряд)`).join(', ')}`);
  if (s.bestSlot) lines.push(`Лучшее время: ${dowShort(s.bestSlot.dow)} ${s.bestSlot.time}, в среднем ${s.bestSlot.avgPresent} чел.`);
  return lines.join('\n');
}
const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** По понедельникам после 10:00 по времени клана; один раз в неделю. */
export async function weeklyReport(ctx: TickCtx, tz: string): Promise<void> {
  const { db, tg } = ctx;
  if ((await getSetting(db, 'weekly_report', '1')) === '0') return;
  const lp = localParts(ctx.nowMs, tz);
  if (lp.isoDow !== 1 || lp.hour < 10) return;
  if ((await getSetting(db, 'weekly_last')) === lp.date) return;
  await setSetting(db, 'weekly_last', lp.date);
  const text = await buildWeeklyReport(db, tz, ctx.nowMs);
  if (!text) return;
  for (const id of ctx.adminIds) { try { await tg.send(id, text); } catch { /* админ не открывал бота в личке */ } }
}
