const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!BOT_TOKEN) {
  throw new Error('TELEGRAM_BOT_TOKEN не задан. Проверь local-test/config.json');
}

const API_URL = `https://api.telegram.org/bot${BOT_TOKEN}`;

async function call(method, payload) {
  const res = await fetch(`${API_URL}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(`Telegram API ${method}: ${data.description || 'unknown error'}`);
  }
  return data.result;
}

export const api = {
  sendMessage(chatId, text, options = {}) {
    return call('sendMessage', { chat_id: chatId, text, ...options });
  },
  editMessageText(chatId, messageId, text, options = {}) {
    return call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...options,
    });
  },
  answerCallbackQuery(callbackQueryId, options = {}) {
    return call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...options,
    });
  },
  getUpdates(offset, timeout = 25) {
    return call('getUpdates', { offset, timeout });
  },
  getMe() {
    return call('getMe', {});
  },
};