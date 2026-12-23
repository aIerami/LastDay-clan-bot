// Регистрирует вебхук с секретом и нужными типами апдейтов.
// Запуск:  TELEGRAM_BOT_TOKEN=... WEBHOOK_SECRET=... WORKER_URL=https://имя.workers.dev node scripts/set-webhook.mjs
const { TELEGRAM_BOT_TOKEN: token, WEBHOOK_SECRET: secret, WORKER_URL: base } = process.env;
if (!token || !secret || !base) { console.error('Нужны TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET и WORKER_URL'); process.exit(1); }
const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    url: base.replace(/\/$/, '') + '/webhook',
    secret_token: secret,
    allowed_updates: ['message', 'callback_query', 'chat_member', 'my_chat_member'],
    drop_pending_updates: true,
  }),
});
console.log(await res.json());
