let BOT_TOKEN = null;

export function setBotToken(token) {
  BOT_TOKEN = token;
}

async function call(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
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
    return call('editMessageText', { chat_id: chatId, message_id: messageId, text, ...options });
  },
  answerCallbackQuery(callbackQueryId, options = {}) {
    return call('answerCallbackQuery', { callback_query_id: callbackQueryId, ...options });
  },
};