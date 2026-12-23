import { all, first, getSetting, nowSec, run } from '../db';
import type { AnnouncementRow, MemberRow } from '../types';
import { esc, TgError, type Tg } from '../telegram';
import { memberLabel, mention } from './members';
import { logMessage } from './occurrences';

export const getAnnouncement = (db: D1Database, id: number) => first<AnnouncementRow>(db, 'SELECT * FROM announcements WHERE id = ?', id);

async function counts(db: D1Database, id: number) {
  const read = (await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM announcement_reads r JOIN members m ON m.user_id = r.user_id AND m.is_active = 1 WHERE r.announcement_id = ?', id))!.n;
  const total = (await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM members WHERE is_active = 1'))!.n;
  return { read, total };
}

export async function renderAnnouncement(db: D1Database, a: AnnouncementRow) {
  const c = await counts(db, a.id);
  return {
    text: `📢 <b>Объявление</b>\n\n${esc(a.text)}`,
    markup: { inline_keyboard: [[{ text: `✅ Прочитал (${c.read}/${c.total})`, callback_data: `ann:${a.id}` }]] },
  };
}

/** Создаёт объявление; если срок наступил, сразу публикует. */
export async function createAnnouncement(db: D1Database, tg: Tg, nowMs: number, i: { text: string; pin: boolean; publish_at: number | null }): Promise<number> {
  const text = i.text.trim().slice(0, 3000);
  if (!text) throw new Error('INVALID_INPUT');
  const nowS = nowSec(nowMs);
  const r = await run(db, 'INSERT INTO announcements (text, pin, publish_at, status, created_at) VALUES (?,?,?,?,?)', text, i.pin ? 1 : 0, Math.max(i.publish_at ?? nowS, nowS), 'scheduled', nowS);
  if (!i.publish_at || i.publish_at <= nowS) await publishAnnouncement(db, tg, r.lastId, nowMs);
  return r.lastId;
}

export async function publishAnnouncement(db: D1Database, tg: Tg, id: number, nowMs: number): Promise<boolean> {
  const nowS = nowSec(nowMs);
  const chatId = Number(await getSetting(db, 'clan_chat_id', '0'));
  if (!chatId) throw new Error('NO_CLAN_CHAT');
  const thread = Number(await getSetting(db, 'clan_thread_id', '0')) || null;
  const claim = await run(db, "UPDATE announcements SET status = 'sent', sent_at = ?, chat_id = ?, thread_id = ? WHERE id = ? AND status = 'scheduled'", nowS, chatId, thread, id);
  if (claim.changes === 0) return false;
  const a = (await getAnnouncement(db, id))!;
  try {
    const r = await renderAnnouncement(db, a);
    const mid = await tg.send(chatId, r.text, { thread_id: thread, reply_markup: r.markup, pin: !!a.pin });
    await run(db, 'UPDATE announcements SET message_id = ? WHERE id = ?', mid, id);
  } catch (e) {
    if (!(e instanceof TgError && e.permanent)) await run(db, "UPDATE announcements SET status = 'scheduled', sent_at = NULL WHERE id = ?", id); // повторим через минуту
    throw e;
  }
  return true;
}

export async function publishDue(db: D1Database, tg: Tg, nowMs: number): Promise<void> {
  const due = await all<{ id: number }>(db, "SELECT id FROM announcements WHERE status = 'scheduled' AND publish_at IS NOT NULL AND publish_at <= ? ORDER BY publish_at LIMIT 5", nowSec(nowMs));
  for (const d of due) {
    try { await publishAnnouncement(db, tg, d.id, nowMs); } catch (e) { console.error('announcement failed', d.id, e instanceof Error ? e.message : e); }
  }
}

/** Игрок нажал «Прочитал» (в чате или в приложении). */
export async function markRead(db: D1Database, tg: Tg, id: number, userId: number, nowMs: number): Promise<boolean> {
  const a = await getAnnouncement(db, id);
  if (!a || a.status !== 'sent') return false;
  const r = await run(db, 'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id, read_at) VALUES (?,?,?)', id, userId, nowSec(nowMs));
  if (r.changes && a.chat_id && a.message_id) {
    try { const v = await renderAnnouncement(db, a); await tg.edit(a.chat_id, a.message_id, v.text, v.markup); } catch { /* сообщение могли удалить */ }
  }
  return true;
}

export async function readState(db: D1Database, id: number) {
  const members = await all<MemberRow>(db, 'SELECT * FROM members WHERE is_active = 1');
  const reads = new Set((await all<{ user_id: number }>(db, 'SELECT user_id FROM announcement_reads WHERE announcement_id = ?', id)).map(r => r.user_id));
  return { read: members.filter(m => reads.has(m.user_id)), unread: members.filter(m => !reads.has(m.user_id)) };
}

export async function pingUnread(db: D1Database, tg: Tg, a: AnnouncementRow, nowMs: number): Promise<number> {
  if (a.status !== 'sent' || !a.chat_id) throw new Error('INVALID_INPUT');
  const { unread } = await readState(db, a.id);
  for (let i = 0; i < unread.length; i += 20) {
    const chunk = unread.slice(i, i + 20);
    const id = await tg.send(a.chat_id, `👆 Прочитайте объявление и нажмите «Прочитал»: ${chunk.map(mention).join(', ')}`, { thread_id: a.thread_id });
    await logMessage(db, { chat_id: a.chat_id, message_id: id, kind: 'ping', delete_at: nowSec(nowMs) + 24 * 3600 });
  }
  return unread.length;
}

export async function deleteAnnouncement(db: D1Database, tg: Tg, id: number): Promise<void> {
  const a = await getAnnouncement(db, id);
  if (!a) throw new Error('NOT_FOUND');
  if (a.chat_id && a.message_id) { try { await tg.remove(a.chat_id, a.message_id); } catch { /* уже удалено */ } }
  await run(db, 'DELETE FROM announcement_reads WHERE announcement_id = ?', id);
  await run(db, 'DELETE FROM announcements WHERE id = ?', id);
}

export const labelsOf = (ms: MemberRow[]) => ms.map(m => ({ user_id: m.user_id, label: memberLabel(m) }));
