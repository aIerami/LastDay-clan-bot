import { setD1Database } from './sdk-shim/db.js';
import { setBotToken } from './sdk-shim/api.js';
import { validateInitData } from './init-data.js';

import messageHandler from '../tgcloud/handlers/message.js';
import callbackHandler from '../tgcloud/handlers/callback_query.js';

import sendReminder from '../tgcloud/tasks/sendReminder.js';
import sendWeeklyReport from '../tgcloud/tasks/sendWeeklyReport.js';
import remindInactive from '../tgcloud/tasks/remindInactive.js';

import getAdminData from '../tgcloud/endpoints/getAdminData.js';
import saveEvent from '../tgcloud/endpoints/saveEvent.js';
import deleteEvent from '../tgcloud/endpoints/deleteEvent.js';
import sendReminderNow from '../tgcloud/endpoints/sendReminderNow.js';
import saveRules from '../tgcloud/endpoints/saveRules.js';
import saveCountdown from '../tgcloud/endpoints/saveCountdown.js';
import deleteCountdown from '../tgcloud/endpoints/deleteCountdown.js';

const ENDPOINTS = {
  getAdminData, saveEvent, deleteEvent, sendReminderNow,
  saveRules, saveCountdown, deleteCountdown,
};

export default {
  async fetch(request, env, ctx) {
    // ВРЕМЕННАЯ ОТЛАДКА: посмотреть, какой токен приходит в env
    console.log('DEBUG token length:', env.TELEGRAM_BOT_TOKEN ? env.TELEGRAM_BOT_TOKEN.length : 'undefined');
    console.log('DEBUG token preview:', env.TELEGRAM_BOT_TOKEN ? env.TELEGRAM_BOT_TOKEN.slice(0, 10) + '...' + env.TELEGRAM_BOT_TOKEN.slice(-5) : 'undefined');
    setD1Database(env.DB);
    setBotToken(env.TELEGRAM_BOT_TOKEN);

    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/webhook') {
      return handleWebhook(request);
    }

    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, url, env);
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    setD1Database(env.DB);
    setBotToken(env.TELEGRAM_BOT_TOKEN);

    try {
      if (event.cron === '*/3 * * * *') {
        await sendReminder();
      } else if (event.cron === '0 6 * * 2') {
        await sendWeeklyReport();
      } else if (event.cron === '0 8 * * 1') {
        await remindInactive();
      }
    } catch (e) {
      console.error('Scheduled task error:', e.message || e);
    }
  },
};

async function handleWebhook(request) {
  try {
    const update = await request.json();

    if (update.message) {
      await messageHandler(update.message);
    } else if (update.callback_query) {
      await callbackHandler(update.callback_query);
    }

    return new Response('ok', { status: 200 });
  } catch (e) {
    console.error('Webhook error:', e.message || e);
    return new Response('error', { status: 500 });
  }
}

async function handleApi(request, url, env) {
  const name = url.pathname.slice('/api/'.length);
  const endpoint = ENDPOINTS[name];

  if (!endpoint) return jsonResp({ error: 'NOT_FOUND' }, 404);

  try {
    const input = await request.json().catch(() => ({}));

    const auth = request.headers.get('Authorization') || '';
    const initDataStr = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const initData = await validateInitData(initDataStr, env.TELEGRAM_BOT_TOKEN);

    if (!initData || !initData.user) {
      return jsonResp({ error: 'UNAUTHORIZED' }, 401);
    }

    const result = await endpoint(input, { initData });
    return jsonResp(result, 200);
  } catch (e) {
    return jsonResp({ error: e.message || 'ERROR' }, 400);
  }
}

function jsonResp(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}