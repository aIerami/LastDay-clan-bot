import { describe, it, expect } from 'vitest';
import { setup, at, CHAT, ADMIN, TZ, mkEvent } from './helpers';
import { createAnnouncement, markRead, pingUnread, getAnnouncement, publishDue, readState } from '../src/services/announcements';
import { saveGoal, listGoals, goalPct, renderGoals } from '../src/services/goals';
import { membersCsv, attendanceCsv } from '../src/services/exports';
import { anniversaries, tick } from '../src/services/tick';
import { buildWeeklyReport } from '../src/services/report';
import { setSetting, run, all } from '../src/db';
import { setProfile } from '../src/services/members';

const ctx = (s: Awaited<ReturnType<typeof setup>>, nowMs: number) => ({ db: s.db, tg: s.tg, adminIds: [ADMIN], nowMs, tz: TZ });

describe('объявления', () => {
  it('публикуется сразу с кнопкой, «Прочитал» обновляет счётчик и считается один раз', async () => {
    const s = await setup();
    const id = await createAnnouncement(s.db, s.tg, at('12:00'), { text: 'Сбор <в> 20:00', pin: true, publish_at: null });
    expect(s.tg.sent).toHaveLength(1);
    expect(s.tg.sent[0].text).toContain('Сбор &lt;в&gt; 20:00');
    expect(s.tg.sent[0].opts?.pin).toBe(true);
    expect(JSON.stringify(s.tg.sent[0].opts?.reply_markup)).toContain(`ann:${id}`);
    expect(await markRead(s.db, s.tg, id, 2, at('12:01'))).toBe(true);
    await markRead(s.db, s.tg, id, 2, at('12:02'));            // повторное нажатие
    expect(s.tg.edits).toHaveLength(1);
    expect(s.tg.edits[0].text).toContain('Объявление');
    const st = await readState(s.db, id);
    expect(st.read.map(m => m.user_id)).toEqual([2]);
    expect(st.unread).toHaveLength(4);
  });

  it('отложенное уходит по времени ровно один раз; не прочитавших можно пингануть', async () => {
    const s = await setup();
    const id = await createAnnouncement(s.db, s.tg, at('12:00'), { text: 'Позже', pin: false, publish_at: at('15:00') / 1000 });
    expect(s.tg.sent).toHaveLength(0);
    await publishDue(s.db, s.tg, at('14:59'));
    expect(s.tg.sent).toHaveLength(0);
    await publishDue(s.db, s.tg, at('15:00'));
    await publishDue(s.db, s.tg, at('15:01'));
    expect(s.tg.sent).toHaveLength(1);
    await markRead(s.db, s.tg, id, 2, at('15:05'));
    const a = (await getAnnouncement(s.db, id))!;
    expect(await pingUnread(s.db, s.tg, a, at('15:10'))).toBe(4);
    expect(s.tg.sent[1].text).not.toContain('Волк');
  });

  it('ошибка отправки не теряет объявление: повтор в следующую минуту', async () => {
    const s = await setup();
    s.tg.failSend = () => ({ permanent: false, message: 'net' } as any);
    await createAnnouncement(s.db, s.tg, at('12:00'), { text: 'X', pin: false, publish_at: at('12:00') / 1000 - 5 }).catch(() => {});
    s.tg.failSend = null;
    await tick(ctx(s, at('12:01')));
    expect(s.tg.sent.some(m => m.text.includes('Объявление'))).toBe(true);
  });
});

describe('цели клана', () => {
  it('прогресс считается и не превышает 100%; некорректное отвергается', async () => {
    const s = await setup();
    await saveGoal(s.db, { title: 'Очки сезона', current: 2500, target: 10000, unit: 'очков', deadline: null });
    await saveGoal(s.db, { title: 'Готово', current: 120, target: 100, unit: '', deadline: null });
    const g = await listGoals(s.db);
    expect(g.map(x => goalPct(x))).toEqual([25, 100]);   // незавершённые выше
    expect(renderGoals(g)).toContain('25%');
    await expect(saveGoal(s.db, { title: '', current: 1, target: 1, unit: '', deadline: null })).rejects.toThrow();
    await expect(saveGoal(s.db, { title: 'a', current: 1, target: 0, unit: '', deadline: null })).rejects.toThrow();
  });
});

describe('выгрузка, отчёт, годовщины', () => {
  it('CSV: разделитель, BOM и защита от формул', async () => {
    const s = await setup();
    await setProfile(s.db, 2, { game_nick: '=cmd|x', position: 'Лидер; главный' });
    const csv = await membersCsv(s.db);
    expect(csv.startsWith('\ufeffID;')).toBe(true);
    expect(csv).toContain("'=cmd|x");
    expect(csv).toContain('"Лидер; главный"');
  });

  it('явка в CSV и недельный отчёт появляются после закрытого события', async () => {
    const s = await setup();
    await mkEvent(s.db, {});
    for (const d of ['2026-12-14', '2026-12-15', '2026-12-16']) {
      const day = Date.parse(`${d}T18:30:00+06:00`);
      await tick(ctx(s, day));              // создаёт и анонсирует
      await tick(ctx(s, Date.parse(`${d}T21:30:00+06:00`)));  // закрывает
    }
    const csv = await attendanceCsv(s.db, TZ, at('12:00'), 30);
    expect(csv.split('\r\n').length).toBeGreaterThan(3);
    const rep = await buildWeeklyReport(s.db, TZ, at('12:00'));
    expect(rep).toContain('Итоги недели');
  });

  it('недельный отчёт: только по понедельникам после 10:00 и один раз', async () => {
    const s = await setup();
    await mkEvent(s.db, {});
    for (const d of ['2026-12-18', '2026-12-19']) {
      await tick(ctx(s, Date.parse(`${d}T18:30:00+06:00`)));
      await tick(ctx(s, Date.parse(`${d}T21:30:00+06:00`)));
    }
    s.tg.sent.length = 0;
    await tick(ctx(s, at('09:30')));                       // понедельник, рано
    expect(s.tg.sent.filter(m => m.text.includes('Итоги недели'))).toHaveLength(0);
    await tick(ctx(s, at('10:05')));
    await tick(ctx(s, at('10:06')));
    expect(s.tg.sent.filter(m => m.text.includes('Итоги недели') && m.chatId === ADMIN)).toHaveLength(1);
  });

  it('годовщины: только если включены, от 1 года, с правильным склонением', async () => {
    const s = await setup();
    await setProfile(s.db, 2, { joined_on: '2024-12-21' });
    await setProfile(s.db, 3, { joined_on: '2021-12-21' });
    await setProfile(s.db, 4, { joined_on: '2026-12-21' });   // сегодня вступил, годовщины нет
    await anniversaries(ctx(s, at('10:00')), TZ);
    expect(s.tg.sent).toHaveLength(0);                         // выключено
    await setSetting(s.db, 'anniversaries', '1');
    await anniversaries(ctx(s, at('10:00')), TZ);
    await anniversaries(ctx(s, at('10:30')), TZ);
    expect(s.tg.sent).toHaveLength(1);
    expect(s.tg.sent[0].text).toContain('2 года');
    expect(s.tg.sent[0].text).toContain('5 лет');
    expect(s.tg.sent[0].text).not.toContain('Кактус');
    await expect(setProfile(s.db, 2, { joined_on: '31.02.2020' })).rejects.toThrow();
  });
});
