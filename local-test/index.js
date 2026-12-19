import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '..');

// ---------- 1. Конфиг ----------
const configPath = path.join(__dirname, 'config.json');
let config = {};
if (fs.existsSync(configPath)) {
  config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
}

if (!process.env.TELEGRAM_BOT_TOKEN) {
  process.env.TELEGRAM_BOT_TOKEN = config.TELEGRAM_BOT_TOKEN || '';
}

if (!process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN.includes('вставь')) {
  console.error('❌ Не задан TELEGRAM_BOT_TOKEN.');
  console.error('   Открой local-test/config.json и впиши токен от @BotFather.');
  process.exit(1);
}

if (!process.env.LOCAL_DB_PATH) {
  process.env.LOCAL_DB_PATH = path.join(__dirname, 'bot.db');
}

// ---------- 2. Установка SDK-шимa ----------
function installSdkShim() {
  const src = path.join(__dirname, 'sdk-shim');
  const dst = path.join(projectRoot, 'node_modules', 'sdk');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  console.log('✅ SDK-шим установлен в node_modules/sdk');
}

installSdkShim();

// ---------- 3. Проверка better-sqlite3 ----------
try {
  await import('better-sqlite3');
} catch (e) {
  console.error('❌ Не установлен better-sqlite3.');
  console.error('   Запусти в корне проекта:  npm install');
  process.exit(1);
}

// ---------- 4. Динамические импорты (после установки шима) ----------
const { api } = await import('sdk');
const messageHandler = (await import('../tgcloud/handlers/message.js')).default;
const callbackHandler = (await import('../tgcloud/handlers/callback_query.js')).default;
const reminderTask = (await import('../tgcloud/tasks/sendReminder.js')).default;

// ---------- 5. Long polling ----------
let offset = 0;

async function pollOnce() {
  try {
    const updates = await api.getUpdates(offset, 25);
    for (const u of updates) {
      offset = u.update_id + 1;
      try {
        if (u.message) {
          await messageHandler(u.message);
        } else if (u.callback_query) {
          await callbackHandler(u.callback_query);
        }
      } catch (err) {
        console.error('❌ Ошибка обработки update:', err.message || err);
      }
    }
  } catch (err) {
    console.error('❌ Ошибка polling:', err.message || err);
    await new Promise(r => setTimeout(r, 5000));
  }
}

async function pollLoop() {
  console.log('🤖 Бот запущен, слушаю Telegram...');
  while (true) {
    await pollOnce();
  }
}

// ---------- 6. Расписание напоминаний (каждые 3 минуты) ----------
function startReminderTick() {
  const THREE_MIN = 3 * 60 * 1000;
  setInterval(async () => {
    try {
      await reminderTask();
    } catch (err) {
      console.error('❌ Ошибка sendReminder:', err.message || err);
    }
  }, THREE_MIN);
  console.log('⏰ Напоминания: проверка каждые 3 минуты');
}

// ---------- 7. Запуск ----------
process.on('SIGINT', () => {
  console.log('\n👋 Остановлено');
  process.exit(0);
});

pollLoop();
startReminderTick();