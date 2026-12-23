import type { Env } from './types';
import { handleApi } from './api';
import { processUpdate } from './bot';
import { getBot, makeTg } from './telegram';
import { run, nowSec } from './db';
import { tick } from './services/tick';
import { parseAdminIds } from './auth';

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function handleWebhook(request: Request, env: Env): Promise<Response> {
  // Telegram присылает секрет, который мы сами задали в setWebhook. Без него запрос подделан.
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
  if (!env.WEBHOOK_SECRET || !safeEqual(secret, env.WEBHOOK_SECRET)) return new Response('forbidden', { status: 403 });
  try {
    const update = await request.json<{ update_id: number }>();
    // повторная доставка того же апдейта игнорируется
    const claim = await run(env.DB, 'INSERT OR IGNORE INTO processed_updates (update_id, at) VALUES (?, ?)', update.update_id, nowSec());
    if (claim.changes === 0) return new Response('ok');
    await processUpdate(env, update as never);
  } catch (e) {
    // Всегда 200: иначе Telegram будет бесконечно повторять один и тот же сбойный апдейт.
    console.error('webhook error:', e instanceof Error ? e.message : e);
  }
  return new Response('ok');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/webhook' && request.method === 'POST') return handleWebhook(request, env);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url.pathname.slice(5));
    return env.ASSETS.fetch(request);
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(tick({ db: env.DB, tg: makeTg(getBot(env)), adminIds: parseAdminIds(env.ADMIN_IDS), nowMs: Date.now() }));
  },
} satisfies ExportedHandler<Env>;
