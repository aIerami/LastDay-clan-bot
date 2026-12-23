import { Bot, GrammyError, HttpError, InputFile } from 'grammy';
import type { Env } from './types';

export interface SendOpts { thread_id?: number | null; reply_markup?: unknown; pin?: boolean }

/** Всё, что сервисы умеют делать в Telegram. В тестах подменяется заглушкой. */
export interface Tg {
  send(chatId: number, html: string, opts?: SendOpts): Promise<number>;
  edit(chatId: number, messageId: number, html: string, reply_markup?: unknown): Promise<void>;
  remove(chatId: number, messageId: number): Promise<void>;
  sendDocument(chatId: number, filename: string, content: string, caption?: string): Promise<void>;
}

export class TgError extends Error {
  constructor(public code: number, public description: string) { super(`Telegram ${code}: ${description}`); }
  /** Повторять бессмысленно: бот выгнан из чата, сообщение уже удалено и т.п. */
  get permanent() { return this.code === 400 || this.code === 403; }
}

function wrap(e: unknown): never {
  if (e instanceof GrammyError) throw new TgError(e.error_code, e.description);
  if (e instanceof HttpError) throw new TgError(0, 'network error');
  throw e;
}

export function makeTg(bot: Bot): Tg {
  return {
    async send(chatId, html, opts = {}) {
      try {
        const m = await bot.api.sendMessage(chatId, html, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          ...(opts.thread_id ? { message_thread_id: opts.thread_id } : {}),
          ...(opts.reply_markup ? { reply_markup: opts.reply_markup as any } : {}),
        });
        if (opts.pin) { try { await bot.api.pinChatMessage(chatId, m.message_id, { disable_notification: true }); } catch { /* нет прав */ } }
        return m.message_id;
      } catch (e) { return wrap(e); }
    },
    async edit(chatId, messageId, html, reply_markup) {
      try {
        await bot.api.editMessageText(chatId, messageId, html, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          ...(reply_markup ? { reply_markup: reply_markup as any } : {}),
        });
      } catch (e) {
        if (e instanceof GrammyError && /not modified/i.test(e.description)) return;
        wrap(e);
      }
    },
    async sendDocument(chatId, filename, content, caption) {
      try { await bot.api.sendDocument(chatId, new InputFile(new TextEncoder().encode(content), filename), caption ? { caption } : {}); } catch (e) { wrap(e); }
    },
    async remove(chatId, messageId) {
      try { await bot.api.deleteMessage(chatId, messageId); } catch (e) { wrap(e); }
    },
  };
}

let cached: { token: string; bot: Bot } | null = null;
let botInfoCache: { token: string; info: Bot['botInfo'] } | null = null;

/** getMe нужен один раз на жизнь воркера; дальше берём из памяти. */
export async function getBotInfo(env: Env): Promise<Bot['botInfo']> {
  if (botInfoCache?.token === env.TELEGRAM_BOT_TOKEN) return botInfoCache.info;
  const b = getBot(env);
  await b.init();
  botInfoCache = { token: env.TELEGRAM_BOT_TOKEN, info: b.botInfo };
  return b.botInfo;
}
/** Только для тестов. */
export function primeBotInfo(token: string, info: Bot['botInfo']) { botInfoCache = { token, info }; }
export function getBot(env: Env): Bot {
  if (!cached || cached.token !== env.TELEGRAM_BOT_TOKEN) cached = { token: env.TELEGRAM_BOT_TOKEN, bot: new Bot(env.TELEGRAM_BOT_TOKEN) };
  return cached.bot;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
