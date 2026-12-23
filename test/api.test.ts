import { describe, it, expect } from 'vitest';
import { setup, signInitData, at, TZ } from './helpers';
import { handleApi } from '../src/api';
import { validateInitData } from '../src/auth';
import type { Env } from '../src/types';
import worker from '../src/index';
import { primeBotInfo } from '../src/telegram';

const TOKEN = '123456:TEST-TOKEN';
async function mkEnv() {
  const s = await setup();
  const env = { DB: s.db, ASSETS: {} as Fetcher, TELEGRAM_BOT_TOKEN: TOKEN, WEBHOOK_SECRET: 'sekret_123', ADMIN_IDS: '1', WEBAPP_URL: 'https://x.test/' } as Env;
  return { s, env };
}
const call = async (env: Env, name: string, userId: number | null, body: object = {}, authDate?: number) => {
  const headers: Record<string, string> = {};
  if (userId !== null) headers.Authorization = 'Bearer ' + signInitData(TOKEN, { id: userId, first_name: 'T' }, authDate);
  const res = await handleApi(new Request('https://x.test/api/' + name, { method: 'POST', headers, body: JSON.stringify(body) }), env, name);
  return { status: res.status, body: await res.json() as any };
};

describe('initData', () => {
  it('принимает подлинную подпись, отвергает подделку и устаревшее', async () => {
    const good = signInitData(TOKEN, { id: 7 });
    expect(await validateInitData(good, TOKEN)).toMatchObject({ id: 7 });
    expect(await validateInitData(good, 'другой:токен')).toBeNull();
    expect(await validateInitData(good.replace('%22id%22%3A7', '%22id%22%3A1'), TOKEN)).toBeNull();   // подмена user.id
    expect(await validateInitData(signInitData(TOKEN, { id: 7 }, Math.floor(Date.now() / 1000) - 3 * 86400), TOKEN)).toBeNull();
    expect(await validateInitData('', TOKEN)).toBeNull();
  });
});

describe('права в API', () => {
  it('без подписи — 401; чужой — не админ; гость видит только me', async () => {
    const { env } = await mkEnv();
    expect((await call(env, 'me', null)).status).toBe(401);
    expect((await call(env, 'me', 99)).body.role).toBe('guest');
    expect((await call(env, 'playerHome', 99)).status).toBe(403);
    expect((await call(env, 'listEvents', 2)).status).toBe(403);      // обычный участник
    expect((await call(env, 'stats', 2)).status).toBe(403);           // статистика только у админа
    expect((await call(env, 'saveMember', 2, { user_id: 3, position: 'Лидер' })).status).toBe(403);
    expect((await call(env, 'listEvents', 1)).status).toBe(200);
    expect((await call(env, 'me', 1)).body.role).toBe('admin');
  });

  it('профиль: ник и должность правит админ, день рождения — и админ, и владелец', async () => {
    const { env } = await mkEnv();
    expect((await call(env, 'saveMember', 1, { user_id: 2, game_nick: 'Волк_Одиночка', position: 'Офицер' })).status).toBe(200);
    expect((await call(env, 'setBirthday', 2, { birthday: '05.03', public: true })).status).toBe(200);       // сам
    let m = (await call(env, 'getMember', 1, { user_id: 2 })).body.member;
    expect(m).toMatchObject({ game_nick: 'Волк_Одиночка', position: 'Офицер', birthday: '03-05', birthday_public: true });
    expect((await call(env, 'saveMember', 1, { user_id: 2, birthday: '06.07', birthday_public: false })).status).toBe(200);  // админ
    m = (await call(env, 'getMember', 1, { user_id: 2 })).body.member;
    expect(m).toMatchObject({ birthday: '07-06', birthday_public: false });
    expect((await call(env, 'setBirthday', 2, { birthday: '31.02' })).status).toBe(400);
    expect(m).not.toHaveProperty('level'); expect(m).not.toHaveProperty('game_id');
  });

  it('участник голосует и видит свои события; «всегда иду» и отпуск', async () => {
    const { env, s } = await mkEnv();
    const { vi } = await import('vitest');
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at('12:00'));
    try {
      expect((await call(env, 'saveEvent', 1, { title: 'Распродажа', schedule_type: 'daily', schedule_time: '19:00', reminders: [{ minutes_before: 10 }] })).status).toBe(200);
      const home = (await call(env, 'playerHome', 2)).body;
      expect(home.events[0]).toMatchObject({ title: 'Распродажа', my: 'none', date: '2026-12-21' });
      expect((await call(env, 'setRsvp', 2, { occurrence_id: home.events[0].occurrence_id, status: 'going' })).status).toBe(200);
      expect((await call(env, 'setAlways', 2, { event_id: home.events[0].event_id, on: true })).status).toBe(200);
      expect((await call(env, 'setVacation', 3, { until: '2026-12-30' })).status).toBe(200);
      const again = (await call(env, 'playerHome', 2)).body.events;
      expect(again[0]).toMatchObject({ my: 'going', always: true, going: 1 });
      expect(again[1]).toMatchObject({ my: 'going' });                    // завтра тоже «иду» из-за «всегда»
      expect((await call(env, 'setRsvp', 2, { occurrence_id: 9999, status: 'going' })).status).toBe(404);
      expect((await call(env, 'setRsvp', 2, { occurrence_id: 1, status: 'maybe' })).status).toBe(400);
    } finally { vi.useRealTimers(); }
  });

  it('проверяет вход события', async () => {
    const { env } = await mkEnv();
    const base = { title: 'X', schedule_type: 'daily', schedule_time: '19:00' };
    expect((await call(env, 'saveEvent', 1, { ...base, schedule_time: '25:00' })).status).toBe(400);
    expect((await call(env, 'saveEvent', 1, { ...base, schedule_type: 'once' })).status).toBe(400);     // нет даты
    expect((await call(env, 'saveEvent', 1, { ...base, schedule_type: 'weekly', schedule_days: [] })).status).toBe(400);
    expect((await call(env, 'saveSettings', 1, { tz: 'Mars/Base' })).status).toBe(400);
    expect((await call(env, 'saveSettings', 1, { tz: 'Europe/Moscow' })).status).toBe(200);
  });
});

describe('вебхук', () => {
  const upd = (id: number) => JSON.stringify({ update_id: id, message: { message_id: 1, date: 1, chat: { id: -1001, type: 'group', title: 'g' }, from: { id: 2, is_bot: false, first_name: 'T' }, text: 'привет' } });
  it('без секрета — 403, с секретом — 200 всегда, повтор апдейта игнорируется', async () => {
    const { env } = await mkEnv();
    primeBotInfo(TOKEN, { id: 123456, is_bot: true, first_name: 'Bot', username: 'test_bot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any);
    const post = (secret: string | null, id: number) => worker.fetch(new Request('https://x.test/webhook', { method: 'POST', headers: secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {}, body: upd(id) }), env);
    expect((await post(null, 1)).status).toBe(403);
    expect((await post('wrong', 1)).status).toBe(403);
    expect((await post('sekret_123', 5)).status).toBe(200);           // сбой getMe (нет сети) не должен давать 5xx
    const n = (await (env.DB.prepare('SELECT COUNT(*) AS n FROM processed_updates').first<{ n: number }>()))!.n;
    expect(n).toBe(1);
    expect((await post('sekret_123', 5)).status).toBe(200);
    expect((await (env.DB.prepare('SELECT COUNT(*) AS n FROM processed_updates').first<{ n: number }>()))!.n).toBe(1);
  });

  it('clanInfo, me.now, setEventEnabled', async () => {
    const { env } = await mkEnv();
    expect(typeof (await call(env, 'me', 2)).body.now).toBe('number');
    await call(env, 'setBirthday', 2, { birthday: '05.03', public: true });
    const ci = await call(env, 'clanInfo', 2);
    expect(ci.status).toBe(200);
    expect(ci.body).toHaveProperty('birthdays');
    expect((await call(env, 'clanInfo', 99)).status).toBe(403);
    const evs = (await call(env, 'listEvents', 1)).body.events ?? [];
    if (evs.length) {
      expect((await call(env, 'setEventEnabled', 2, { id: evs[0].id, enabled: false })).status).toBe(403);
      expect((await call(env, 'setEventEnabled', 1, { id: evs[0].id, enabled: false })).status).toBe(200);
    }
  });

  it('этап 3: права и работа объявлений, целей, выгрузки', async () => {
    const { env } = await mkEnv();
    await call(env, 'me', 1);
    expect((await call(env, 'saveAnnouncement', 2, { text: 'x' })).status).toBe(403);
    expect((await call(env, 'saveGoal', 2, { title: 'x', current: 0, target: 1 })).status).toBe(403);
    expect((await call(env, 'exportData', 2, { kind: 'members' })).status).toBe(403);
    expect((await call(env, 'saveAnnouncement', 1, { text: '' })).status).toBe(400);
    expect((await call(env, 'saveAnnouncement', 1, { text: 'Позже', publish_date: '2999-01-01', publish_time: '12:00' })).status).toBe(200);
    expect((await call(env, 'saveGoal', 1, { title: 'Очки', current: 5, target: 10, unit: 'шт' })).status).toBe(200);
    const ci = (await call(env, 'clanInfo', 2)).body;
    expect(ci.goals).toHaveLength(1);
    expect(ci.goals[0].pct).toBe(50);
    expect(ci.announcements).toHaveLength(0);                       // отложенные игрокам не видны
    expect((await call(env, 'saveGoal', 1, { title: 'Плохая', current: 1, target: 0 })).status).toBe(400);
    expect((await call(env, 'ackAnnouncement', 2, { id: 999 })).status).toBe(404);
    expect((await call(env, 'saveMember', 1, { user_id: 2, joined_on: '2024-05-01' })).status).toBe(200);
    expect((await call(env, 'getMember', 1, { user_id: 2 })).body.member.joined_on).toBe('2024-05-01');
    expect((await call(env, 'saveSettings', 1, { welcome_enabled: true, welcome_text: 'Привет, {name}', thread_id: 7 })).status).toBe(200);
    expect((await call(env, 'getSettings', 1)).body).toMatchObject({ welcome_enabled: true, thread_id: 7, weekly_report: true, anniversaries: false });
  });
});
