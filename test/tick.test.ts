import { describe, it, expect } from 'vitest';
import { setup, mkEvent, at, CHAT, ADMIN, TZ, FakeTg } from './helpers';
import { tick } from '../src/services/tick';
import { TgError } from '../src/telegram';
import { all, first } from '../src/db';
import { checkIn, getOccurrence, refreshMessages, rsvpState, setAlways, setAttendanceAdmin, setRsvp } from '../src/services/occurrences';
import { setVacation, setBirthday } from '../src/services/members';
import { computeStats } from '../src/services/stats';
import { getEvent } from '../src/services/events';

const run = (s: Awaited<ReturnType<typeof setup>>, hhmm: string, date?: string) =>
  tick({ db: s.db, tg: s.tg, adminIds: [ADMIN], nowMs: at(hhmm, date), tz: TZ });
const inChat = (tg: FakeTg) => tg.sent.filter(m => m.chatId === CHAT);

describe('напоминания', () => {
  it('шлёт каждое напоминание один раз, в нужное время', async () => {
    const s = await setup(); await mkEvent(s.db);
    await run(s, '17:59'); expect(inChat(s.tg)).toHaveLength(0);
    await run(s, '18:00'); expect(inChat(s.tg)).toHaveLength(1);
    expect(inChat(s.tg)[0].text).toContain('Через 1 ч');
    await run(s, '18:01'); await run(s, '18:02'); expect(inChat(s.tg)).toHaveLength(1);   // без дублей
    await run(s, '18:50'); expect(inChat(s.tg)).toHaveLength(2);
    await run(s, '19:00'); expect(inChat(s.tg)).toHaveLength(3);
    expect(inChat(s.tg)[2].text).toContain('Начинаем');
    expect(inChat(s.tg)[2].opts?.reply_markup).toMatchObject({ inline_keyboard: [[{}, {}], [{ callback_data: expect.stringMatching(/^ci:/) }]] });
  });

  it('догоняет пропущенное в пределах 2 часов, но не старше', async () => {
    const s = await setup(); await mkEvent(s.db);
    await run(s, '18:40');                       // бот «проснулся» поздно: 60-минутное напоминание ещё актуально
    expect(inChat(s.tg)).toHaveLength(1);
    const s2 = await setup(); await mkEvent(s2.db, { reminders: [{ minutes_before: 240 }] });
    await run(s2, '17:01');                      // окно 15:00 + 2 ч уже прошло
    expect(inChat(s2.tg)).toHaveLength(0);
  });

  it('временный сбой Telegram → повтор в следующую минуту; постоянный (бота выгнали) → без повторов', async () => {
    const s = await setup(); await mkEvent(s.db, { reminders: [{ minutes_before: 60 }] });
    s.tg.failSend = () => new TgError(429, 'Too Many Requests');
    await run(s, '18:00'); expect(s.tg.sent).toHaveLength(0);
    s.tg.failSend = null;
    await run(s, '18:01'); expect(inChat(s.tg)).toHaveLength(1);

    const s2 = await setup(); await mkEvent(s2.db, { reminders: [{ minutes_before: 60 }] });
    s2.tg.failSend = () => new TgError(403, 'bot was kicked');
    await run(s2, '18:00'); s2.tg.failSend = null; await run(s2, '18:01');
    expect(s2.tg.sent).toHaveLength(0);
  });

  it('один сломанный чат не блокирует остальные события', async () => {
    const s = await setup();
    await mkEvent(s.db, { chat_id: -999, title: 'Битый чат', reminders: [{ minutes_before: 60 }] });
    await mkEvent(s.db, { title: 'Рабочий', reminders: [{ minutes_before: 60 }] });
    s.tg.failSend = c => (c === -999 ? new TgError(403, 'kicked') : null);
    await run(s, '18:00');
    expect(inChat(s.tg).map(m => m.text).join()).toContain('Рабочий');
  });

  it('событие, созданное после начала, не попадает в просрочку и статистику', async () => {
    const s = await setup(); await mkEvent(s.db);
    await run(s, '23:00');                       // 19:00 + 4 ч: сегодняшнее уже закончилось
    expect(await all(s.db, 'SELECT * FROM occurrences WHERE date = ?', '2026-12-21')).toHaveLength(0);
    expect(inChat(s.tg)).toHaveLength(0);
  });
});

describe('автоудаление', () => {
  it('ежедневные напоминания стираются через 2 часа после начала, в чате и в личке', async () => {
    const s = await setup(); await mkEvent(s.db);
    await s.db.prepare('UPDATE members SET dm_open = 1, dm_reminders = 1 WHERE user_id = 2').run();
    await run(s, '18:00'); await run(s, '18:50'); await run(s, '19:00');
    const occ = (await first<{ id: number }>(s.db, 'SELECT id FROM occurrences LIMIT 1'))!;
    await setRsvp(s.db, occ.id, 2, 'going');
    await run(s, '18:50');                       // ничего лишнего
    await run(s, '20:59'); expect(s.tg.removed).toHaveLength(0);
    await run(s, '21:00'); expect(s.tg.removed.length).toBeGreaterThanOrEqual(3);
    const left = await all(s.db, 'SELECT * FROM message_log WHERE deleted_at IS NULL AND delete_at IS NOT NULL');
    expect(left).toHaveLength(0);
  });

  it('разовые события (турнир) не стираются', async () => {
    const s = await setup();
    await mkEvent(s.db, { title: 'Турнир', schedule_type: 'once', once_date: '2026-12-21', reminders: [{ minutes_before: 60 }] });
    await run(s, '18:00'); await run(s, '23:30');
    expect(s.tg.removed).toHaveLength(0);
  });

  it('сообщение уже удалено вручную (400) → помечаем и не пытаемся снова', async () => {
    const s = await setup(); await mkEvent(s.db, { reminders: [{ minutes_before: 60 }] });
    await run(s, '18:00');
    s.tg.remove = async () => { throw new TgError(400, 'message to delete not found'); };
    await run(s, '21:05');
    expect(await all(s.db, 'SELECT * FROM message_log WHERE deleted_at IS NULL')).toHaveLength(0);
  });
});

describe('RSVP, отпуск, «всегда иду»', () => {
  it('считает по именам, молчащих и отпускников отдельно', async () => {
    const s = await setup(); await mkEvent(s.db, { reminders: [{ minutes_before: 60 }] });
    await run(s, '18:00');
    const occ = (await getOccurrence(s.db, 1))!;
    await setRsvp(s.db, occ.id, 2, 'going'); await setRsvp(s.db, occ.id, 3, 'not_going');
    await setAlways(s.db, occ.event_id, 5, true);                       // Лиса: всегда иду
    await setVacation(s.db, 4, '2026-12-28');                           // Кактус в отпуске
    const st = await rsvpState(s.db, occ);
    expect(st.going.map(m => m.user_id).sort()).toEqual([2, 5]);
    expect(st.notGoing.map(m => m.user_id)).toEqual([3]);
    expect(st.silent.map(m => m.user_id)).toEqual([1]);                // админ молчит, Кактус не считается
    await setRsvp(s.db, occ.id, 5, 'not_going');                        // явный ответ сильнее «всегда иду»
    expect((await rsvpState(s.db, occ)).notGoing.map(m => m.user_id).sort()).toEqual([3, 5]);
  });

  it('после голоса обновляет сообщение', async () => {
    const s = await setup(); const id = await mkEvent(s.db, { reminders: [{ minutes_before: 60 }] });
    await run(s, '18:00');
    const occ = (await getOccurrence(s.db, 1))!; await setRsvp(s.db, occ.id, 2, 'going');
    await refreshMessages(s.db, s.tg, (await getEvent(s.db, id))!, occ, TZ, Math.floor(at('18:01') / 1000));
    expect(s.tg.edits).toHaveLength(1);
    expect(s.tg.edits[0].text).toContain('Пойду · 1');
    expect(s.tg.edits[0].text).toContain('Волк');
  });
});

describe('«Я на месте», итог и статистика', () => {
  it('отметка открывается за 15 минут; решение админа сильнее', async () => {
    const s = await setup(); await mkEvent(s.db); await run(s, '18:00');
    const occ = (await getOccurrence(s.db, 1))!;
    expect(await checkIn(s.db, occ, 2, Math.floor(at('18:30') / 1000))).toBe('too_early');
    expect(await checkIn(s.db, occ, 2, Math.floor(at('18:50') / 1000))).toBe('ok');
    expect(await checkIn(s.db, occ, 3, Math.floor(at('21:30') / 1000))).toBe('too_late');
    await setAttendanceAdmin(s.db, occ.id, 2, false);                   // админ: «на самом деле не был»
    await checkIn(s.db, occ, 2, Math.floor(at('19:05') / 1000));
    expect((await rsvpState(s.db, occ)).present).toHaveLength(0);
  });

  it('после закрытия шлёт админу итог и считает явку без людей в отпуске', async () => {
    const s = await setup(); await mkEvent(s.db);
    for (const day of ['2026-12-21', '2026-12-22', '2026-12-23']) {
      await run(s, '18:00', day);
      const occ = (await first<{ id: number }>(s.db, 'SELECT id FROM occurrences WHERE date = ?', day))!;
      if (day !== '2026-12-23') await checkIn(s.db, (await getOccurrence(s.db, occ.id))!, 2, at('19:00', day) / 1000);   // Волк приходит 2 из 3
      await run(s, '21:05', day);
    }
    const summaries = s.tg.sent.filter(m => m.chatId === ADMIN && m.text.includes('Итог'));
    expect(summaries).toHaveLength(3);
    expect(summaries[0].text).toContain('Пришли: <b>1 из 5</b>');
    const stats = await computeStats(s.db, TZ, at('22:00', '2026-12-23'), 30);
    const wolf = stats.members.find(m => m.user_id === 2)!;
    expect(wolf).toMatchObject({ total: 3, attended: 2, pct: 67, missStreak: 1 });
    expect(stats.members.find(m => m.user_id === 3)).toMatchObject({ pct: 0, missStreak: 3 });
    expect(stats.atRisk.map(m => m.user_id)).toContain(3);
    expect(stats.teamPct).toBe(13);                                       // 2 из 15
  });
});

describe('дни рождения', () => {
  it('поздравляет только тех, кто разрешил, один раз в день после 09:00', async () => {
    const s = await setup();
    await setBirthday(s.db, 2, '21.12', true);       // сам игрок
    await setBirthday(s.db, 3, '21.12', false);      // не разрешил показывать
    await run(s, '08:59'); expect(inChat(s.tg)).toHaveLength(0);
    await run(s, '09:00'); await run(s, '09:01');
    expect(inChat(s.tg)).toHaveLength(1);
    expect(inChat(s.tg)[0].text).toContain('Волк'); expect(inChat(s.tg)[0].text).not.toContain('Ржавый');
  });
  it('29 февраля в невисокосный год — 28-го', async () => {
    const s = await setup(); await setBirthday(s.db, 2, '29.02', true);
    await run(s, '10:00', '2027-02-28');
    expect(inChat(s.tg)).toHaveLength(1);
  });
});
