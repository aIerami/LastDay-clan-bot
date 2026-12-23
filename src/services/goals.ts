import { all, first, nowSec, run } from '../db';
import type { GoalRow } from '../types';
import { esc } from '../telegram';
import { isDate } from '../time';

export const listGoals = (db: D1Database) => all<GoalRow>(db, 'SELECT * FROM goals ORDER BY (current >= target), id DESC');
export const goalPct = (g: Pick<GoalRow, 'current' | 'target'>) => (g.target > 0 ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0);

export async function saveGoal(db: D1Database, i: { id?: number; title: string; current: number; target: number; unit: string; deadline: string | null }): Promise<number> {
  const title = i.title.trim().slice(0, 80);
  if (!title || !Number.isFinite(i.current) || !Number.isFinite(i.target) || i.target <= 0 || i.current < 0 || i.target > 1e12 || i.current > 1e12) throw new Error('INVALID_INPUT');
  if (i.deadline && !isDate(i.deadline)) throw new Error('BAD_DATE');
  const unit = i.unit.trim().slice(0, 16), now = nowSec();
  if (i.id) {
    const r = await run(db, 'UPDATE goals SET title=?, current=?, target=?, unit=?, deadline=?, updated_at=? WHERE id=?', title, i.current, i.target, unit, i.deadline || null, now, i.id);
    if (!r.changes) throw new Error('NOT_FOUND');
    return i.id;
  }
  return (await run(db, 'INSERT INTO goals (title, current, target, unit, deadline, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', title, i.current, i.target, unit, i.deadline || null, now, now)).lastId;
}
export const deleteGoal = (db: D1Database, id: number) => run(db, 'DELETE FROM goals WHERE id = ?', id);
export const getGoal = (db: D1Database, id: number) => first<GoalRow>(db, 'SELECT * FROM goals WHERE id = ?', id);

const num = (n: number) => new Intl.NumberFormat('ru-RU').format(n);
export function renderGoals(goals: GoalRow[]): string {
  if (!goals.length) return 'Целей клана пока нет.';
  return '🎯 <b>Цели клана</b>\n\n' + goals.map(g => {
    const p = goalPct(g), filled = Math.round(p / 10);
    return `<b>${esc(g.title)}</b>${p >= 100 ? ' ✅' : ''}\n${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} ${p}% · ${num(g.current)} из ${num(g.target)}${g.unit ? ' ' + esc(g.unit) : ''}`;
  }).join('\n\n');
}
