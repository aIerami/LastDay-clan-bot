import { Bot, type Context } from 'grammy';
import type { Update } from 'grammy/types';
import type { Env } from './types';
import { first, getSetting, nowSec, run, setSetting } from './db';
import { dateLabel, humanDuration, localParts } from './time';
import { esc, getBotInfo, makeTg, type Tg } from './telegram';
import { getMember, markDmOpen, memberLabel, upsertFromTg } from './services/members';
import { checkIn, getOccurrence, refreshMessages, rsvpState, setRsvp } from './services/occurrences';
import { markRead } from './services/announcements';
import { listGoals, renderGoals } from './services/goals';
import { logMessage } from './services/occurrences';
import { mention } from './services/members';
import { upcoming } from './services/upcoming';
import { getTz, pingSilent } from './services/tick';
import { parseAdminIds } from './auth';
import type { EventRow } from './types';

const HELP =
  '<b>Команды</b>\n' +
  '/events — события на ближайшие дни\n' +
  '/next — ближайшее событие и ваш ответ\n' +
  '/rules — правила клана\n' +
  '/goals — цели клана\n' +
  '/start в личке — открыть приложение клана';

export async function processUpdate(env: Env, update: Update): Promise<void> {
  const bot = new Bot(env.TELEGRAM_BOT_TOKEN, { botInfo: await getBotInfo(env) });
  registerHandlers(bot, env);
  await bot.handleUpdate(update);
}

function registerHandlers(bot: Bot, env: Env) {
  const db = env.DB;
  const tg: Tg = makeTg(bot);
  const adminIds = parseAdminIds(env.ADMIN_IDS);
  const isAdmin = (id?: number) => !!id && adminIds.includes(id);
  const webapp = (env.WEBAPP_URL ?? '').startsWith('https://') ? env.WEBAPP_URL : '';

  const clanChatId = async () => Number(await getSetting(db, 'clan_chat_id', '0'));
  const inClanChat = async (ctx: Context) => {
    const t = ctx.chat?.type;
    if (t !== 'group' && t !== 'supergroup') return false;
    const id = await clanChatId();
    return !id || id === ctx.chat!.id;
  };

  // Любое сообщение в клановом чате регистрирует автора как участника.
  bot.use(async (ctx, next) => {
    if (ctx.from && !ctx.from.is_bot && (await inClanChat(ctx))) await upsertFromTg(db, ctx.from);
    await next();
  });

  // ---------- команды ----------
  bot.command('start', async ctx => {
    if (ctx.chat.type === 'private') {
      const m = await getMember(db, ctx.from!.id);
      if (!m && !isAdmin(ctx.from!.id)) {
        await ctx.reply('Привет! Я клановый бот. Чтобы я вас узнал, напишите что-нибудь в клановом чате.');
        return;
      }
      if (!m) await upsertFromTg(db, ctx.from!);
      await markDmOpen(db, ctx.from!.id);
      await ctx.reply('Готово. Теперь я могу присылать вам личные напоминания, если вы включите их в приложении.',
        webapp ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть приложение', web_app: { url: webapp } }]] } } : {});
      return;
    }
    await ctx.reply('Бот на связи. Команды: /help');
  });

  bot.command('help', ctx => ctx.reply(HELP, { parse_mode: 'HTML' }));

  bot.command('setup', async ctx => {
    if (!isAdmin(ctx.from?.id)) return;
    if (ctx.chat.type === 'private') { await ctx.reply('Выполните /setup в клановом чате.'); return; }
    await setSetting(db, 'clan_chat_id', String(ctx.chat.id));
    await setSetting(db, 'clan_thread_id', String(ctx.message?.is_topic_message ? ctx.message.message_thread_id ?? 0 : 0));
    await upsertFromTg(db, ctx.from!);
    await ctx.reply('Этот чат назначен клановым. Новые события по умолчанию будут публиковаться сюда.');
  });

  bot.command('admin', async ctx => {
    if (!isAdmin(ctx.from?.id)) return;
    if (ctx.chat.type !== 'private') { await ctx.reply('Напишите /admin мне в личные сообщения.'); return; }
    if (!webapp) { await ctx.reply('Адрес приложения не задан (WEBAPP_URL).'); return; }
    await ctx.reply('Админ-панель:', { reply_markup: { inline_keyboard: [[{ text: 'Открыть админку', web_app: { url: webapp } }]] } });
  });

  bot.command('setrules', async ctx => {
    if (!isAdmin(ctx.from?.id)) return;
    const text = ctx.match.trim();
    if (!text) { await ctx.reply('Использование: /setrules текст правил'); return; }
    await setSetting(db, 'rules_text', text.slice(0, 3500));
    await ctx.reply('Правила сохранены.');
  });

  bot.command('rules', async ctx => {
    const text = await getSetting(db, 'rules_text');
    await ctx.reply(text ? esc(text) : 'Правила клана ещё не заданы.', { parse_mode: 'HTML' });
  });

  bot.command('goals', async ctx => {
    await ctx.reply(renderGoals(await listGoals(db)), { parse_mode: 'HTML' });
  });

  bot.command('events', async ctx => {
    const tz = await getTz(db);
    const now = Date.now();
    const today = localParts(now, tz).date;
    const list = (await upcoming(db, tz, now, 2)).filter(u => u.ev.chat_id === ctx.chat.id || ctx.chat.type === 'private');
    if (!list.length) { await ctx.reply('Ближайших событий нет.'); return; }
    const lines = ['📅 <b>Ближайшие события</b>'];
    for (const { ev, occ } of list) lines.push(`${dateLabel(occ.date, today)}, ${ev.schedule_time} — ${esc(ev.title)}`);
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' });
  });

  bot.command('next', async ctx => {
    const tz = await getTz(db);
    const now = Date.now();
    const nowS = nowSec(now);
    const next = (await upcoming(db, tz, now, 7)).find(u => u.occ.starts_at > nowS);
    if (!next) { await ctx.reply('Ближайших событий нет.'); return; }
    const st = await rsvpState(db, next.occ);
    const v = st.vote.get(ctx.from!.id);
    const mine = v === 'going' ? 'вы идёте' : v === 'not_going' ? 'вы не идёте' : 'вы не ответили';
    await ctx.reply(`⏭ <b>${esc(next.ev.title)}</b>\nЧерез ${humanDuration(next.occ.starts_at - nowS)} · ${mine}`, { parse_mode: 'HTML' });
  });

  bot.command('ping', async ctx => {
    if (!isAdmin(ctx.from?.id)) return;
    const tz = await getTz(db);
    const now = Date.now();
    const nowS = nowSec(now);
    const next = (await upcoming(db, tz, now, 7)).find(u => u.occ.starts_at > nowS && u.ev.chat_id === ctx.chat.id);
    if (!next) { await ctx.reply('Нет ближайших событий для этого чата.'); return; }
    const n = await pingSilent({ db, tg, adminIds, nowMs: now, tz }, tz, next.ev, next.occ);
    if (!n) await ctx.reply('Все уже ответили.');
  });

  // ---------- кнопки ----------
  bot.callbackQuery(/^rsvp:(g|n):(\d+)$/, async ctx => {
    const occ = await getOccurrence(db, Number(ctx.match[2]));
    if (!occ || occ.status === 'closed') { await ctx.answerCallbackQuery({ text: 'Событие уже закончилось' }); return; }
    await upsertFromTg(db, ctx.from);
    await setRsvp(db, occ.id, ctx.from.id, ctx.match[1] === 'g' ? 'going' : 'not_going');
    const ev = await first<EventRow>(db, 'SELECT * FROM events WHERE id = ?', occ.event_id);
    await ctx.answerCallbackQuery({ text: ctx.match[1] === 'g' ? 'Записал: идёте' : 'Записал: не идёте' });
    if (ev) await refreshMessages(db, tg, ev, occ, await getTz(db), nowSec());
  });

  bot.callbackQuery(/^ci:(\d+)$/, async ctx => {
    const occ = await getOccurrence(db, Number(ctx.match[1]));
    if (!occ) { await ctx.answerCallbackQuery({ text: 'Событие не найдено' }); return; }
    await upsertFromTg(db, ctx.from);
    const r = await checkIn(db, occ, ctx.from.id, nowSec());
    if (r === 'too_early') { await ctx.answerCallbackQuery({ text: 'Отметка откроется за 15 минут до начала', show_alert: true }); return; }
    if (r === 'too_late') { await ctx.answerCallbackQuery({ text: 'Отметка уже закрыта', show_alert: true }); return; }
    await ctx.answerCallbackQuery({ text: 'Вы отмечены на месте' });
    const ev = await first<EventRow>(db, 'SELECT * FROM events WHERE id = ?', occ.event_id);
    if (ev) await refreshMessages(db, tg, ev, occ, await getTz(db), nowSec());
  });

  bot.callbackQuery(/^ann:(\d+)$/, async ctx => {
    await upsertFromTg(db, ctx.from);
    const ok = await markRead(db, tg, Number(ctx.match[1]), ctx.from.id, Date.now());
    await ctx.answerCallbackQuery({ text: ok ? 'Отмечено: прочитано' : 'Объявление не найдено' });
  });

  // ---------- вход и выход из чата ----------
  // Приветствие новичка. Служебное «вошёл в чат» убираем, если у бота есть право удалять сообщения.
  bot.on('message:new_chat_members', async ctx => {
    if (ctx.chat.id !== (await clanChatId())) return;
    const people = ctx.message.new_chat_members.filter(u => !u.is_bot);
    for (const u of people) await upsertFromTg(db, u);
    try { await tg.remove(ctx.chat.id, ctx.message.message_id); } catch { /* нет прав */ }
    if (!people.length || (await getSetting(db, 'welcome_enabled', '0')) !== '1') return;
    const names = people.map(u => `<a href="tg://user?id=${u.id}">${esc([u.first_name, u.last_name].filter(Boolean).join(' ') || 'новичок')}</a>`).join(', ');
    const tpl = (await getSetting(db, 'welcome_text')) || 'Добро пожаловать в клан, {name}! Правила: /rules, расписание: /events';
    const thread = Number(await getSetting(db, 'clan_thread_id', '0')) || null;
    const text = esc(tpl).replace(/\{name\}/g, names);
    const id = await tg.send(ctx.chat.id, text, { thread_id: thread });
    await logMessage(db, { chat_id: ctx.chat.id, message_id: id, kind: 'other', delete_at: nowSec() + 24 * 3600 });
  });

  bot.on('chat_member', async ctx => {
    const id = await clanChatId();
    if (!id || ctx.chat.id !== id) return;
    const u = ctx.chatMember.new_chat_member;
    if (u.user.is_bot) return;
    if (['left', 'kicked'].includes(u.status)) await run(db, 'UPDATE members SET is_active = 0, updated_at = ? WHERE user_id = ?', nowSec(), u.user.id);
    else { await upsertFromTg(db, u.user); await run(db, 'UPDATE members SET is_active = 1 WHERE user_id = ?', u.user.id); }
  });

  bot.catch(err => console.error('bot error:', err.error instanceof Error ? err.error.message : err.error));
}

export { memberLabel };
