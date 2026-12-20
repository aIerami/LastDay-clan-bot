import { api, db } from 'sdk';
import { chats } from '../schema.js';

/**
 * Ответ на сообщение пользователя — в ту же тему, где он написал.
 * В обычных группах message.message_thread_id отсутствует → options не меняются.
 */
export function replyTo(message, text, options = {}) {
  const merged = { ...options };
  if (message && message.message_thread_id) {
    merged.message_thread_id = message.message_thread_id;
  }
  return api.sendMessage(message.chat.id, text, merged);
}

/**
 * Проактивная отправка (напоминания по расписанию, «Отправить сейчас»).
 * Использует thread_id из настроек чата, если задан.
 */
export async function sendToChat(chatId, text, options = {}) {
  const chat = await db.select(chats).where({ chat_id: chatId }).first();
  const merged = { ...options };
  if (chat && chat.thread_id) {
    merged.message_thread_id = chat.thread_id;
  }
  return api.sendMessage(chatId, text, merged);
}