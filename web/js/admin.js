/* Экраны админа */
(function () {
  'use strict';
  const A = window.App, h = A.html;
  const A_NAV = (active, v) => Object.assign({ nav: 'admin', active }, v);
  const plusBtn = (to, label) => h`<button class="btn icon" style="width:46px" aria-label="${label}" data-act="go" data-to="${to}">${A.icon('plus')}</button>`;
  const backBtn = to => h`<button class="btn2 icon" aria-label="Назад" data-act="go" data-to="${to}">${A.icon('back')}</button>`;
  const absDate = d => { const [, m, dd] = d.split('-').map(Number); return `${A.DOW[A.isoDow(d)]}, ${dd} ${['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][m - 1]}`; };
  const seg = (items, cur, act, key) => h`<div class="seg" role="group">${items.map(([v, t]) => h`<button type="button" class="${String(v) === String(cur) ? 'on' : ''}" data-act="${act}" data-${key}="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`)}</div>`;

  function scheduleText(e) {
    const t = e.schedule_time;
    if (e.schedule_type === 'daily') return `Каждый день · ${t}`;
    if (e.schedule_type === 'weekdays') return `По будням · ${t}`;
    if (e.schedule_type === 'weekends') return `По выходным · ${t}`;
    if (e.schedule_type === 'weekly') return `${JSON.parse(e.schedule_days || '[]').map(d => A.DOW[d]).join(', ')} · ${t}`;
    return `${absDate(e.once_date)} · ${t} · разовое`;
  }

  // ---------- главная ----------
  A.route('/home', async () => {
    const d = await A.api('adminDashboard');
    A.skew = d.now - Math.floor(Date.now() / 1000);
    const next = d.events[0];
    const delta = d.week.teamPct != null && d.week.prev != null ? d.week.teamPct - d.week.prev : null;
    const hero = next
      ? h`<section class="card" style="padding:16px">
          <div class="r sp"><span class="lbl">Ближайшее событие</span><span class="chip am" data-cd="${next.starts_at}">${A.cd(next.starts_at)}</span></div>
          <div style="font-size:20px;font-weight:700;margin-top:8px">${next.title}</div>
          <div class="muted" style="font-size:13px;margin-top:2px">${A.fmtDate(next.date)}, ${next.time}${next.recurring ? ' · повторяется' : ''}</div>
          <div class="bar" style="margin-top:14px" role="img" aria-label="Пойдут ${next.going}, не смогут ${next.not_going}, не ответили ${next.silent}">
            <div style="flex:${next.going};background:var(--gr)"></div><div style="flex:${next.not_going};background:var(--rd)"></div><div style="flex:${next.silent};background:var(--s3)"></div>
          </div>
          <div class="r g12 small" style="margin-top:10px;color:var(--tx2)">
            <span class="r g6"><i class="dot" style="background:var(--gr)"></i>Пойду ${next.going}</span>
            <span class="r g6"><i class="dot" style="background:var(--rd)"></i>Не смогу ${next.not_going}</span>
            <span class="r g6"><i class="dot" style="background:var(--mu2)"></i>Молчат ${next.silent}</span>
          </div>
          <div class="col g8" style="margin-top:14px">
            <button class="btn" data-act="ping" data-occ="${next.occurrence_id}" ${next.silent ? '' : 'disabled'}>${A.icon('mega')}Пингануть молчащих (${next.silent})</button>
            <button class="btn2" data-act="go" data-to="/occ/${next.occurrence_id}">Участники и отметки</button>
          </div></section>`
      : h`<div class="card empty">Событий пока нет.<br><button class="btn" data-act="go" data-to="/event/new">Создать событие</button></div>`;
    const seenEv = new Set(); const upcomingRows = d.events.slice(1).filter(e => !seenEv.has(e.event_id) && seenEv.add(e.event_id)).slice(0, 3);
    const rows = upcomingRows.map(e => h`<button class="row" data-act="go" data-to="/occ/${e.occurrence_id}">
        <div style="width:92px;flex:none;white-space:nowrap" class="b">${A.fmtDate(e.date)}<div class="muted small" style="font-weight:500">${e.time}</div></div>
        <div class="f1"><div class="b" style="font-size:14px">${e.title}</div><div class="muted small">пойдут ${e.going} · молчат ${e.silent}</div></div>${A.icon('chev', 'color:var(--mu2)')}</button>`);
    return A_NAV('/home', {
      label: 'Админ-панель', title: 'Главная',
      right: h`<span class="chip"><i class="dot" style="background:var(--gr)"></i>Бот онлайн</span>`,
      body: h`${hero}
        <section class="r g12">
          <div class="card f1"><div class="lbl">Явка за неделю</div>
            <div class="r g8" style="margin-top:6px;align-items:baseline"><span style="font-size:30px;font-weight:800">${d.week.teamPct == null ? '—' : d.week.teamPct + '%'}</span>
            ${delta != null ? h`<span class="small b" style="color:${delta >= 0 ? 'var(--gr)' : 'var(--rd)'}">${delta >= 0 ? '+' : '−'}${Math.abs(delta)} п.п.</span>` : ''}</div></div>
          <button class="card f1" style="text-align:left;cursor:pointer" data-act="go" data-to="/stats"><div class="lbl">Под риском</div>
            <div style="font-size:30px;font-weight:800;margin-top:6px;color:${d.atRisk ? 'var(--am)' : 'var(--gr)'}">${d.atRisk}</div>
            <div class="muted small" style="margin-top:6px">пропустили 3 события подряд</div></button>
        </section>
        ${rows.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Дальше по расписанию</div>${rows}</section>` : ''}`,
    });
  });
  A.actions.ping = async el => {
    el.disabled = true;
    const r = await A.api('pingSilent', { occurrence_id: Number(el.dataset.occ) });
    A.toast(r.pinged ? `Напомнил ${r.pinged} игрокам` : 'Все уже ответили');
    A.render();
  };

  // ---------- участники события ----------
  A.route('/occ/:id', async ({ id }) => {
    const d = await A.api('occurrenceDetail', { occurrence_id: Number(id) });
    const sec = (title, list, cls) => list.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px"><span class="chip ${cls}">${list.length}</span> ${title}</div>
      ${list.map(m => h`<div class="row" style="cursor:default">${A.avatar(m.label, m.user_id, 34)}<div class="f1 b" style="font-size:14px">${m.label}</div>
        <button class="chip btn-chip ${m.present ? 'gr' : ''}" data-act="att" data-occ="${id}" data-uid="${m.user_id}" data-v="${m.present ? 0 : 1}" aria-pressed="${m.present}">${m.present ? 'На месте' : 'Не отмечен'}</button></div>`)}</section>` : '';
    const occ = d.occurrence;
    return {
      nav: null, back: '/home', label: `${A.fmtDate(occ.date)}, ${d.event ? d.event.time : ''}`, title: d.event ? d.event.title : 'Событие', right: backBtn('/home'),
      body: h`<div class="muted small">Здесь можно поправить отметки «Я на месте». Решение админа сильнее отметки игрока.</div>
        ${sec('Идут', d.going, 'gr')}${sec('Не ответили', d.silent, 'am')}${sec('Не идут', d.not_going, 'rd')}
        ${d.silent.length && occ.status === 'open' ? h`<button class="btn" data-act="ping" data-occ="${id}">${A.icon('mega')}Пингануть молчащих (${d.silent.length})</button>` : ''}`,
    };
  });
  A.actions.att = async el => {
    await A.api('setAttendance', { occurrence_id: Number(el.dataset.occ), user_id: Number(el.dataset.uid), attended: el.dataset.v === '1' });
    A.render();
  };

  // ---------- события: список ----------
  A.route('/events', async () => {
    const d = await A.api('listEvents');
    const f = (A.state = A.state || {}).evf || 'all';
    const list = d.events.filter(e => f === 'all' || (f === 'rec' ? e.schedule_type !== 'once' : e.schedule_type === 'once'));
    const card = e => h`<section class="card col g10" style="${e.enabled ? '' : 'opacity:.6'}">
      <div class="r sp g12"><button style="all:unset;cursor:pointer;min-width:0;flex:1" data-act="go" data-to="/event/${e.id}"><div class="b" style="font-size:16px">${e.title}</div><div class="muted" style="font-size:13px;margin-top:2px">${scheduleText(e)}${e.enabled ? '' : ' · пауза'}</div></button>
        <input class="sw" type="checkbox" ${e.enabled ? 'checked' : ''} data-change="ev-toggle" data-id="${e.id}" aria-label="Событие «${e.title}» включено"></div>
      <div class="r g6" style="flex-wrap:wrap">${e.reminders.filter(r => r.enabled).map(r => h`<span class="chip">${A.fmtRem(r.minutes_before)}</span>`)}</div>
      ${e.autodelete_minutes ? h`<div class="r g8 small" style="color:var(--gr);line-height:1.3">${A.icon('trash')}Напоминания стираются через ${A.fmtDur(e.autodelete_minutes * 60)} после начала</div>` : ''}</section>`;
    return A_NAV('/events', {
      label: 'Расписание', title: 'События', right: plusBtn('/event/new', 'Новое событие'),
      body: h`<div class="seg" role="group">${[['all', `Все · ${d.events.length}`], ['rec', 'Повторяются'], ['once', 'Разовые']].map(([v, t]) => h`<button class="${f === v ? 'on' : ''}" data-act="ev-filter" data-f="${v}">${t}</button>`)}</div>
        ${list.length ? list.map(card) : h`<div class="card empty">Здесь пусто.<br><button class="btn" data-act="go" data-to="/event/new">Создать событие</button></div>`}
        ${d.clan_chat_id ? '' : h`<div class="card small" style="color:var(--am)">Клановый чат не привязан: напишите боту /setup в клановом чате, иначе события некуда публиковать.</div>`}`,
    });
  });
  A.actions['ev-filter'] = el => { A.state.evf = el.dataset.f; A.render(); };
  A.actions['ev-toggle'] = async el => { await A.api('setEventEnabled', { id: Number(el.dataset.id), enabled: el.checked }); A.render(); };

  // ---------- редактор события ----------
  const REM_PRESETS = [1440, 120, 60, 30, 15, 10, 5];
  const TYPES = [['daily', 'Каждый день'], ['weekdays', 'По будням'], ['weekends', 'По выходным'], ['weekly', 'По дням недели'], ['once', 'Разово']];

  function newDraft() { return { key: 'new', id: null, title: '', text: '', type: 'daily', time: '19:00', days: [], once_date: '', reminders: [60, 10, 0], remTexts: {}, autodelete: 120, track: true, enabled: true }; }
  function fromEvent(e) {
    return { key: String(e.id), id: e.id, title: e.title, text: e.text, type: e.schedule_type, time: e.schedule_time, days: JSON.parse(e.schedule_days || '[]'), once_date: e.once_date || '',
      reminders: e.reminders.filter(r => r.enabled).map(r => r.minutes_before), remTexts: Object.fromEntries(e.reminders.map(r => [r.minutes_before, r.text_override || ''])),
      autodelete: e.autodelete_minutes || 0, track: !!e.track_attendance, enabled: !!e.enabled };
  }

  A.route('/event/:id', async ({ id }) => {
    if (!A.draft || A.draft.key !== id) {
      if (id === 'new') A.draft = newDraft();
      else { const d = await A.api('listEvents'); const e = d.events.find(x => String(x.id) === id); if (!e) throw new Error('Событие не найдено'); A.draft = fromEvent(e); }
    }
    const d = A.draft;
    const rems = [...d.reminders].sort((a, b) => b - a);
    const free = REM_PRESETS.filter(m => !d.reminders.includes(m));
    const days = [1, 2, 3, 4, 5, 6, 7];
    return {
      nav: null, back: '/events', label: d.id ? 'Редактирование' : 'Новое событие', title: 'Событие',
      right: d.id ? h`<button class="btn2 icon danger" aria-label="Удалить событие" data-act="ev-del">${A.icon('trash')}</button>` : '',
      body: h`
        <label><span class="lbl">Название</span><input class="f" type="text" maxlength="80" value="${d.title}" data-bind="title" placeholder="Например, Ежедневная распродажа"></label>
        <div class="r g12">
          <label style="flex:1.1"><span class="lbl">Время</span><input class="f" type="time" value="${d.time}" data-bind="time" style="padding:0 10px"></label>
          <label style="flex:1.5"><span class="lbl">Повторение</span>
            <select class="f" data-change="ev-type">${TYPES.map(([v, t]) => h`<option value="${v}" ${d.type === v ? 'selected' : ''}>${t}</option>`)}</select></label>
        </div>
        ${d.type === 'weekly' ? h`<div class="days" role="group" aria-label="Дни недели">${days.map(n => h`<label><input type="checkbox" ${d.days.includes(n) ? 'checked' : ''} data-change="ev-day" data-d="${n}"><span>${A.DOW[n]}</span></label>`)}</div>` : ''}
        ${d.type === 'once' ? h`<label><span class="lbl">Дата</span><input class="f" type="date" value="${d.once_date}" data-bind="once_date"></label>` : ''}
        <div><span class="lbl">Напоминания</span>
          <div class="r g6" style="flex-wrap:wrap;margin-top:8px">
            ${rems.map(m => h`<span class="chip" style="min-height:32px">${A.fmtRem(m)}<button aria-label="Убрать напоминание ${A.fmtRem(m)}" data-act="rem-del" data-m="${m}" style="all:unset;cursor:pointer;display:flex">${A.icon('x', 'width:14px;height:14px;color:var(--mu)')}</button></span>`)}
            ${!d.reminders.includes(0) ? h`<button class="chip btn-chip" style="background:none;border:1px dashed var(--mu2)" data-act="rem-add" data-m="0">+ в начале</button>` : ''}
            ${free.length ? h`<select class="chip btn-chip" style="background:none;border:1px dashed var(--mu2);appearance:none" aria-label="Добавить напоминание" data-change="rem-add-sel"><option value="">+ добавить</option>${free.map(m => h`<option value="${m}">${A.fmtRem(m)}</option>`)}</select>` : ''}
          </div></div>
        <label><span class="lbl">Текст напоминания</span><textarea class="f" rows="2" maxlength="1000" data-bind="text" placeholder="Что написать в чате">${d.text}</textarea></label>
        <section class="card col g10">
          <div class="r sp g12"><div><div class="b">Стирать напоминания</div><div class="muted small" style="margin-top:2px;line-height:1.3">В чате и в личных сообщениях</div></div>
            <input class="sw" type="checkbox" ${d.autodelete ? 'checked' : ''} data-change="ad-toggle" aria-label="Стирать напоминания"></div>
          ${d.autodelete ? h`<div class="r g10"><span class="muted" style="font-size:13px">Через</span><div class="f1">${seg([[60, '1 ч'], [120, '2 ч'], [240, '4 ч']], d.autodelete, 'ad-set', 'm')}</div><span class="muted" style="font-size:13px">после начала</span></div>` : ''}
        </section>
        <section class="card r sp g12"><div><div class="b">Учитывать в статистике</div><div class="muted small" style="margin-top:2px;line-height:1.3">Кнопка «Я на месте» и явка</div></div>
          <input class="sw" type="checkbox" ${d.track ? 'checked' : ''} data-change="ev-track" aria-label="Учитывать явку"></section>`,
      foot: h`${d.id ? h`<button class="btn2" style="flex:1" data-act="ev-now">Отправить сейчас</button>` : ''}<button class="btn" style="flex:1" data-act="ev-save">Сохранить</button>`,
    };
  });
  A.actions['ev-type'] = el => { A.draft.type = el.value; if (el.value === 'once' && A.draft.autodelete) A.draft.autodelete = 0; if (el.value !== 'once' && !A.draft.autodelete && !A.draft.id) A.draft.autodelete = 120; A.render(); };
  A.actions['ev-day'] = el => { const n = Number(el.dataset.d), s = new Set(A.draft.days); el.checked ? s.add(n) : s.delete(n); A.draft.days = [...s].sort(); };
  A.actions['ev-track'] = el => { A.draft.track = el.checked; };
  A.actions['ad-toggle'] = el => { A.draft.autodelete = el.checked ? 120 : 0; A.render(); };
  A.actions['ad-set'] = el => { A.draft.autodelete = Number(el.dataset.m); A.render(); };
  A.actions['rem-del'] = el => { A.draft.reminders = A.draft.reminders.filter(m => m !== Number(el.dataset.m)); A.render(); };
  A.actions['rem-add'] = el => { const m = Number(el.dataset.m); if (!A.draft.reminders.includes(m)) A.draft.reminders.push(m); A.render(); };
  A.actions['rem-add-sel'] = el => { if (!el.value) return; const m = Number(el.value); if (!A.draft.reminders.includes(m)) A.draft.reminders.push(m); A.render(); };

  function payload() {
    const d = A.draft;
    if (!d.title.trim()) throw new Error('Введите название');
    if (!/^\d{2}:\d{2}$/.test(d.time)) throw new Error('Укажите время');
    if (d.type === 'weekly' && !d.days.length) throw new Error('Выберите дни недели');
    if (d.type === 'once' && !d.once_date) throw new Error('Укажите дату');
    return {
      id: d.id || undefined, title: d.title.trim(), text: d.text, schedule_type: d.type, schedule_days: d.days, schedule_time: d.time,
      once_date: d.type === 'once' ? d.once_date : null, enabled: d.enabled, autodelete_minutes: d.autodelete || 0, track_attendance: d.track,
      reminders: d.reminders.map(m => ({ minutes_before: m, text_override: d.remTexts[m] || '' })),
    };
  }
  A.actions['ev-save'] = async () => { const r = await A.api('saveEvent', payload()); A.draft = null; A.toast('Сохранено'); A.go('/events'); return r; };
  A.actions['ev-now'] = async () => { const r = await A.api('saveEvent', payload()); await A.api('sendEventNow', { id: r.id }); A.draft.id = r.id; A.draft.key = String(r.id); A.toast('Отправлено в чат'); };
  A.actions['ev-del'] = async () => {
    if (!(await A.confirm('Удалить событие и его напоминания?'))) return;
    await A.api('deleteEvent', { id: A.draft.id }); A.draft = null; A.toast('Удалено'); A.go('/events');
  };

  // ---------- игроки ----------
  A.route('/players', async () => {
    const d = await A.api('listMembers');
    const st = (A.state = A.state || {}); const f = st.plf || 'all';
    const act = d.members.filter(m => m.is_active);
    const filters = { all: m => m.is_active, risk: m => m.is_active && m.at_risk, vac: m => m.is_active && m.on_vacation, nonick: m => m.is_active && !m.game_nick, left: m => !m.is_active };
    const counts = Object.fromEntries(Object.entries(filters).map(([k, fn]) => [k, d.members.filter(fn).length]));
    const chips = [['all', 'Все'], ['risk', 'Под риском'], ['vac', 'В отпуске'], ['nonick', 'Без ника'], ['left', 'Вышли']].filter(([k]) => k === 'all' || counts[k] > 0 || k === f);
    const list = d.members.filter(filters[f]);
    const row = m => { const name = m.game_nick || m.display_name || m.label; const sub = [m.username ? '@' + m.username : (m.game_nick ? m.display_name : ''), m.position].filter(Boolean).join(' · ');
      return h`<button class="row" data-act="go" data-to="/player/${m.user_id}" data-name="${(name + ' ' + m.username).toLowerCase()}" style="padding:9px 0">${A.avatar(name, m.user_id)}
        <div class="f1"><div class="b" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name}</div><div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sub || 'нет данных профиля'}</div></div>
        ${m.on_vacation ? h`<span class="chip">отпуск</span>` : m.pct == null ? h`<span class="muted">—</span>` : h`<div style="width:64px;text-align:right"><div class="b" style="color:${A.pctColor(m.pct)}">${m.pct}%</div><div class="pbar" style="height:4px;margin-top:4px"><i style="width:${m.pct}%;background:${A.pctColor(m.pct)}"></i></div></div>`}</button>`; };
    return A_NAV('/players', {
      label: 'Состав клана', title: 'Игроки',
      body: h`<div style="position:relative">${A.icon('search', 'position:absolute;left:14px;top:20px;color:var(--mu)')}<input class="f" style="padding-left:42px" type="search" placeholder="Поиск по нику" aria-label="Поиск по нику" data-bind="search"></div>
        <div class="r g6" style="overflow-x:auto;flex:none">${chips.map(([k, t]) => h`<button class="chip btn-chip ${f === k ? 'solid' : ''}" data-act="pl-filter" data-f="${k}">${t}${k === 'all' ? ` ${act.length}` : ` ${counts[k]}`}</button>`)}</div>
        ${list.length ? h`<section class="card pad0" id="pl-list">${list.map(row)}</section>` : h`<div class="card empty">Никого нет. Участники появляются, когда пишут в клановом чате.</div>`}`,
    });
  });
  A.actions['pl-filter'] = el => { A.state.plf = el.dataset.f; A.render(); };
  A.inputs.search = el => { const q = el.value.trim().toLowerCase(); document.querySelectorAll('#pl-list [data-name]').forEach(r => { r.hidden = q && !r.dataset.name.includes(q); }); };

  // ---------- профиль игрока (правит админ) ----------
  A.route('/player/:id', async ({ id }) => {
    const d = await A.api('getMember', { user_id: Number(id) });
    const m = d.member, s = d.stats;
    const name = m.game_nick || m.display_name || m.label;
    const dots = [...d.recent].reverse();
    return {
      nav: null, back: '/players', label: 'Профиль игрока', title: name, right: s && (s.missStreak >= 3 || (s.total >= 4 && s.pct < 50)) ? h`<span class="chip rd">Под риском</span>` : '',
      body: h`
        <div class="r g12">${A.avatar(name, m.user_id, 56)}<div><div class="muted" style="font-size:13px">${m.username ? '@' + m.username : ''} ${m.display_name && m.display_name !== name ? '· ' + m.display_name : ''}</div></div></div>
        <section class="card col g10">
          <div class="r g10"><label class="f1"><span class="lbl">Игровой ник</span><input class="f" id="pf-nick" maxlength="40" value="${m.game_nick}" placeholder="${m.display_name}"></label>
            <label class="f1"><span class="lbl">Должность</span><input class="f" id="pf-pos" maxlength="40" value="${m.position}" placeholder="Например, Офицер"></label></div>
          <div class="r g10"><label style="width:132px"><span class="lbl">День рождения</span><input class="f" id="pf-bd" inputmode="numeric" maxlength="5" value="${A.fmtBirthday(m.birthday)}" placeholder="ДД.ММ"></label>
            <label class="r g10 f1" style="margin-top:22px"><input class="sw" id="pf-bdpub" type="checkbox" ${m.birthday_public ? 'checked' : ''}><span style="font-size:13px;line-height:1.3">Поздравлять в чате</span></label></div>
          <label><span class="lbl">В клане с (для годовщин)</span><input class="f" id="pf-jo" type="date" value="${m.joined_on || ''}"></label>
          <label class="r sp g12" style="padding-top:4px"><span><span class="b">Состоит в клане</span><span class="muted small" style="display:block;margin-top:2px">Выключите, если игрок вышел</span></span><input class="sw" id="pf-active" type="checkbox" ${m.is_active ? 'checked' : ''}></label>
        </section>
        <section class="card"><div class="r sp"><span class="lbl">Явка, 30 дней</span><span class="muted small">${s ? `${s.attended} из ${s.total} событий` : 'пока нет данных'}</span></div>
          ${s ? h`<div class="r g10" style="margin-top:6px;align-items:baseline"><span style="font-size:30px;font-weight:800;color:${A.pctColor(s.pct)}">${s.pct}%</span></div>
            <div class="dots" style="margin-top:10px" role="img" aria-label="Последние события: ${dots.map(x => (x.attended ? 'пришёл' : 'пропуск')).join(', ')}">${dots.map(x => h`<span style="background:${x.attended ? 'var(--gr)' : 'var(--rd)'}"></span>`)}</div>
            ${s.missStreak ? h`<div class="muted small" style="margin-top:8px">Пропустил ${s.missStreak} подряд</div>` : ''}` : ''}
        </section>
        <section class="card col g10"><span class="lbl">Заметки · видите только вы</span>
          ${d.notes.map(n => h`<div class="r g10" style="font-size:13px;line-height:1.35;align-items:flex-start"><span class="chip ${n.kind === 'warning' ? 'am' : ''}">${A.fmtDateTime(n.created_at)}</span><span class="f1">${n.kind === 'warning' ? 'Предупреждение: ' : ''}${n.text}</span>
            <button class="chip btn-chip" aria-label="Удалить заметку" data-act="note-del" data-id="${n.id}" style="min-height:32px;padding:0 8px">${A.icon('x', 'width:14px;height:14px')}</button></div>`)}
          <textarea class="f" id="pf-note" rows="2" maxlength="500" placeholder="Новая заметка"></textarea>
          <div class="r g8"><select class="f" id="pf-kind" style="margin-top:0;height:40px"><option value="note">Заметка</option><option value="warning">Предупреждение</option></select><button class="btn2 sm" style="width:auto;flex:none" data-act="note-add" data-uid="${m.user_id}">Добавить</button></div>
        </section>`,
      foot: h`<button class="btn2" style="flex:1" data-act="go" data-to="/players">Назад</button><button class="btn" style="flex:1" data-act="pf-save" data-uid="${m.user_id}">Сохранить</button>`,
    };
  });
  const $ = id => document.getElementById(id);
  A.actions['pf-save'] = async el => {
    await A.api('saveMember', { user_id: Number(el.dataset.uid), game_nick: $('pf-nick').value, position: $('pf-pos').value, birthday: $('pf-bd').value.trim() || null, birthday_public: $('pf-bdpub').checked, is_active: $('pf-active').checked, joined_on: $('pf-jo').value || null });
    A.toast('Сохранено'); A.go('/players');
  };
  A.actions['note-add'] = async el => { await A.api('addNote', { user_id: Number(el.dataset.uid), kind: $('pf-kind').value, text: $('pf-note').value }); A.render(); };
  A.actions['note-del'] = async el => { await A.api('deleteNote', { id: Number(el.dataset.id) }); A.render(); };

  // ---------- статистика ----------
  A.route('/stats', async () => {
    const st = (A.state = A.state || {}); const days = st.days || 30;
    const d = await A.api('stats', { days });
    const delta = d.teamPct != null && d.prevTeamPct != null ? d.teamPct - d.prevTeamPct : null;
    const times = [...new Set(d.heatmap.map(x => x.time))].sort();
    const cell = (dow, t) => { const x = d.heatmap.find(y => y.dow === dow && y.time === t); return x ? `<div class="c" style="background:rgba(242,163,58,${Math.max(.12, x.pct / 100).toFixed(2)})" title="${x.pct}%"></div>` : '<div class="c" style="background:var(--s1)"></div>'; };
    return A_NAV('/stats', {
      label: 'Только для админа', title: 'Статистика',
      body: h`${seg([[7, '7 дней'], [30, '30 дней'], [90, '90 дней']], days, 'st-days', 'd')}
        <section class="card"><div class="r sp"><span class="lbl">Явка по неделям</span>${delta != null ? h`<span class="small b" style="color:${delta >= 0 ? 'var(--gr)' : 'var(--rd)'}">${delta >= 0 ? '+' : '−'}${Math.abs(delta)} п.п. к прошлому периоду</span>` : ''}</div>
          ${d.weekly.length ? h`<div class="bars" role="img" aria-label="Явка по неделям: ${d.weekly.map(w => w.pct + '%').join(', ')}">${d.weekly.map((w, i) => h`<div class="${i === d.weekly.length - 1 ? 'last' : ''}">${i === d.weekly.length - 1 ? h`<div class="small b" style="color:var(--am);text-align:center;margin-bottom:3px">${w.pct}%</div>` : ''}<i style="height:${Math.max(w.pct, 3)}%"></i></div>`)}</div>
            <div class="r g6" style="margin-top:6px">${d.weekly.map(w => h`<div class="f1 muted" style="text-align:center;font-size:10px">${w.week.slice(8)}.${w.week.slice(5, 7)}</div>`)}</div>` : h`<div class="muted" style="padding:20px 0;text-align:center">Данные появятся после первых событий с отметками «Я на месте».</div>`}</section>
        <section class="card"><div class="lbl">Когда вы собираетесь лучше всего</div>
          ${times.length ? h`<div class="heat" role="img" aria-label="Тепловая карта явки по дням недели и времени"><div></div>${[1, 2, 3, 4, 5, 6, 7].map(n => h`<div class="h">${A.DOW[n]}</div>`)}
            ${times.map(t => h`<div class="t">${t}</div>${A.raw([1, 2, 3, 4, 5, 6, 7].map(n => cell(n, t)).join(''))}`)}</div>
            <div style="font-size:13px;color:var(--tx2);margin-top:10px;line-height:1.35">${d.bestSlot ? h`Лучше всего: <b style="color:var(--am)">${A.DOW[d.bestSlot.dow]} ${d.bestSlot.time}</b> — в среднем ${d.bestSlot.avgPresent} чел.` : 'Нужно хотя бы 2 события в одно и то же время, чтобы найти лучшее.'}</div>` : h`<div class="muted" style="padding:16px 0;text-align:center">Пока нет данных</div>`}</section>
        <section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Под риском</div>
          ${d.atRisk.length ? d.atRisk.map(m => h`<button class="row" data-act="go" data-to="/player/${m.user_id}"><div class="f1"><div class="b" style="font-size:14px">${m.label}</div><div class="muted small">явка ${m.pct}% за ${d.days} дн.</div></div><span class="chip rd">${m.missStreak} подряд</span>${A.icon('chev', 'color:var(--mu2)')}</button>`)
            : h`<div class="muted" style="padding:10px 0 14px">Никто не пропускает 3 события подряд.</div>`}</section>`,
    });
  });
  A.actions['st-days'] = el => { A.state.days = Number(el.dataset.d); A.render(); };

  // ---------- ещё: настройки ----------
  const ZONES = ['Europe/Kaliningrad', 'Europe/Moscow', 'Europe/Samara', 'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Novosibirsk', 'Asia/Krasnoyarsk', 'Asia/Irkutsk', 'Asia/Yakutsk', 'Asia/Vladivostok', 'Europe/Kyiv', 'Europe/Minsk', 'Asia/Almaty', 'Asia/Tashkent', 'Asia/Tbilisi', 'Asia/Baku', 'Europe/Berlin', 'UTC'];
  const zoneLabel = z => { try { const p = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(x => x.type === 'timeZoneName'); return `${z} (${p ? p.value.replace('GMT', 'UTC') : ''})`; } catch (_) { return z; } };
  A.route('/more', async () => {
    const s = await A.api('getSettings');
    const zones = ZONES.includes(s.tz) ? ZONES : [s.tz, ...ZONES];
    return A_NAV('/more', {
      label: 'Управление', title: 'Ещё',
      body: h`<section class="card col g10"><span class="lbl">Клан</span>
          <div class="small" style="color:${s.clan_chat_id ? 'var(--gr)' : 'var(--am)'}">${s.clan_chat_id ? 'Клановый чат привязан' : 'Чат не привязан: выполните /setup в клановом чате'}</div>
          <label><span class="lbl">Часовой пояс</span><select class="f" id="st-tz">${zones.map(z => h`<option value="${z}" ${z === s.tz ? 'selected' : ''}>${zoneLabel(z)}</option>`)}</select></label>
          <div class="r g10"><label class="f1"><span class="lbl">Тихие часы с</span><input class="f" id="st-qs" type="time" value="${s.quiet_start}"></label><label class="f1"><span class="lbl">до</span><input class="f" id="st-qe" type="time" value="${s.quiet_end}"></label></div>
          <div class="muted small" style="line-height:1.35">В тихие часы бот не присылает личные напоминания. В чат напоминания приходят всегда.</div></section>
        <section class="card pad0">
          <button class="row" data-act="go" data-to="/announcements"><div class="f1"><div class="b">Объявления</div><div class="muted small">Публикация в чат, кто прочитал</div></div>${A.icon('chev', 'color:var(--mu2)')}</button>
          <button class="row" data-act="go" data-to="/goals"><div class="f1"><div class="b">Цели клана</div><div class="muted small">Прогресс-бары для игроков</div></div>${A.icon('chev', 'color:var(--mu2)')}</button></section>
        <section class="card"><label><span class="lbl">Правила клана</span><textarea class="f" id="st-rules" rows="5" maxlength="3500" placeholder="Что видят участники на вкладке «Клан»">${s.rules_text}</textarea></label></section>
        <section class="card col g10"><span class="lbl">Чат и автоматика</span>
          <label><span class="lbl">Тема форума (ID, 0 — без темы)</span><input class="f" id="st-thread" inputmode="numeric" value="${s.thread_id}"></label>
          <div class="muted small" style="line-height:1.35">Объявления, поздравления и приветствия идут в эту тему. Проще всего выполнить /setup внутри нужной темы.</div>
          <div class="r sp g12"><div><div class="b" style="font-size:14px">Недельный отчёт</div><div class="muted small" style="line-height:1.3">В личку админу по понедельникам в 10:00</div></div><input class="sw" id="st-weekly" type="checkbox" ${s.weekly_report ? 'checked' : ''} aria-label="Недельный отчёт"></div>
          <div class="r sp g12"><div><div class="b" style="font-size:14px">Годовщины в клане</div><div class="muted small" style="line-height:1.3">Нужна дата вступления в профиле игрока</div></div><input class="sw" id="st-anniv" type="checkbox" ${s.anniversaries ? 'checked' : ''} aria-label="Годовщины"></div>
          <div class="r sp g12"><div><div class="b" style="font-size:14px">Приветствие новичков</div><div class="muted small" style="line-height:1.3">Исчезает через сутки</div></div><input class="sw" id="st-welcome" type="checkbox" ${s.welcome_enabled ? 'checked' : ''} aria-label="Приветствие"></div>
          <label><span class="lbl">Текст приветствия ({name} — имя новичка)</span><textarea class="f" id="st-wtext" rows="3" maxlength="500" placeholder="Добро пожаловать в клан, {name}! Правила: /rules">${s.welcome_text}</textarea></label></section>
        <section class="card col g10"><span class="lbl">Выгрузка (файл придёт вам в личку от бота)</span>
          <div class="r g8" style="flex-wrap:wrap"><button class="btn2 sm" data-act="export" data-k="members">Участники CSV</button><button class="btn2 sm" data-act="export" data-k="attendance">Явка 30 дней CSV</button><button class="btn2 sm" data-act="export" data-k="backup">Резервная копия</button></div></section>
        <button class="btn" data-act="st-save">Сохранить</button>
        <button class="btn2" data-act="go" data-to="/p/home">Открыть как игрок</button>`,
    });
  });
  A.actions.export = async el => { await A.api('exportData', { kind: el.dataset.k, days: 30 }); A.toast('Файл отправлен вам в личку'); };
  A.actions['st-save'] = async () => {
    await A.api('saveSettings', { tz: $('st-tz').value, quiet_start: $('st-qs').value, quiet_end: $('st-qe').value, rules_text: $('st-rules').value, thread_id: Number($('st-thread').value || 0), weekly_report: $('st-weekly').checked, anniversaries: $('st-anniv').checked, welcome_enabled: $('st-welcome').checked, welcome_text: $('st-wtext').value });
    A.me = await A.api('me'); A.toast('Сохранено'); A.render();
  };

  // ---------- объявления ----------
  const fmtTs = unix => { const d = new Date(unix * 1000); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  A.route('/announcements', async () => {
    const d = await A.api('listAnnouncements');
    return {
      nav: null, back: '/more', label: 'Для клана', title: 'Объявления',
      body: h`<section class="card col g10"><span class="lbl">Новое объявление</span>
          <textarea class="f" id="an-text" rows="4" maxlength="3000" placeholder="Текст для клана"></textarea>
          <label class="r sp g12"><span class="b" style="font-size:14px">Закрепить в чате</span><input class="sw" id="an-pin" type="checkbox"></label>
          <div class="r g10"><label class="f1"><span class="lbl">Отложить: дата</span><input class="f" id="an-date" type="date"></label><label class="f1"><span class="lbl">время</span><input class="f" id="an-time" type="time" value="12:00"></label></div>
          <div class="muted small" style="line-height:1.35">Без даты объявление уйдёт в чат сразу, с кнопкой «Прочитал».</div>
          <button class="btn" data-act="an-save">Опубликовать</button></section>
        ${d.announcements.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Все объявления</div>
          ${d.announcements.map(a => h`<button class="row" data-act="go" data-to="/announcement/${a.id}"><div class="f1"><div class="b" style="font-size:14px">${short(a.text, 70)}</div>
            <div class="muted small">${a.status === 'scheduled' ? 'Запланировано на ' + fmtTs(a.publish_at) : fmtTs(a.sent_at) + (a.pin ? ' · закреплено' : '')}</div></div>
            ${a.status === 'scheduled' ? h`<span class="chip am">ждёт</span>` : h`<span class="chip ${a.read >= d.total ? 'gr' : ''}">${a.read}/${d.total}</span>`}</button>`)}</section>`
          : h`<div class="card empty">Объявлений пока нет.</div>`}`,
    };
  });
  A.actions['an-save'] = async () => {
    const text = document.getElementById('an-text').value.trim();
    if (!text) throw new Error('Введите текст объявления');
    const date = document.getElementById('an-date').value;
    await A.api('saveAnnouncement', { text, pin: document.getElementById('an-pin').checked, publish_date: date || undefined, publish_time: document.getElementById('an-time').value });
    A.toast(date ? 'Запланировано' : 'Опубликовано в чате'); A.render();
  };
  A.route('/announcement/:id', async ({ id }) => {
    const d = await A.api('announcementDetail', { id: Number(id) });
    const a = d.announcement, sent = a.status === 'sent';
    const list = (arr, cls) => arr.length ? h`<div class="r g6" style="flex-wrap:wrap;margin-top:8px">${arr.map(m => h`<span class="chip ${cls}">${m.label}</span>`)}</div>` : h`<div class="muted small" style="margin-top:8px">Никого</div>`;
    return {
      nav: null, back: '/announcements', label: sent ? 'Опубликовано ' + fmtTs(a.sent_at) : 'Запланировано на ' + fmtTs(a.publish_at), title: 'Объявление',
      right: h`<button class="btn2 icon danger" aria-label="Удалить объявление" data-act="an-del" data-id="${a.id}">${A.icon('trash')}</button>`,
      body: h`<section class="card"><div style="white-space:pre-wrap;font-size:14px;line-height:1.5">${a.text}</div></section>
        ${sent ? h`<section class="card"><div class="lbl">Не прочитали · ${d.unread.length}</div>${list(d.unread, 'am')}
            ${d.unread.length ? h`<button class="btn2" style="margin-top:12px;width:100%" data-act="an-ping" data-id="${a.id}">Напомнить в чате</button>` : ''}</section>
          <section class="card"><div class="lbl">Прочитали · ${d.read.length}</div>${list(d.read, 'gr')}</section>`
          : h`<div class="card small muted">Объявление ещё не опубликовано, статистика чтения появится после публикации.</div>`}`,
    };
  });
  A.actions['an-ping'] = async el => { const r = await A.api('pingUnread', { id: Number(el.dataset.id) }); A.toast(r.pinged ? `Напомнили: ${r.pinged}` : 'Все прочитали'); };
  A.actions['an-del'] = async el => {
    if (!(await A.confirm('Удалить объявление, в том числе из чата?'))) return;
    await A.api('deleteAnnouncement', { id: Number(el.dataset.id) }); A.toast('Удалено'); A.go('/announcements');
  };

  // ---------- цели клана ----------
  const nf = n => new Intl.NumberFormat('ru-RU').format(n);
  A.route('/goals', async () => {
    const d = await A.api('listGoals');
    A._goals = d.goals;
    return {
      nav: null, back: '/more', label: 'Для клана', title: 'Цели клана', right: h`<button class="btn icon" style="width:46px" aria-label="Новая цель" data-act="gl-open" data-id="0">${A.icon('plus')}</button>`,
      body: d.goals.length ? d.goals.map(g => h`<button class="card" style="text-align:left;width:100%" data-act="gl-open" data-id="${g.id}">
          <div class="r sp"><span class="b">${g.title}</span><span class="b" style="color:${g.pct >= 100 ? 'var(--gr)' : 'var(--am)'}">${g.pct}%</span></div>
          <div class="pbar" style="margin:10px 0 6px"><i style="width:${g.pct}%;${g.pct >= 100 ? 'background:var(--gr)' : ''}"></i></div>
          <div class="muted small">${nf(g.current)} из ${nf(g.target)}${g.unit ? ' ' + g.unit : ''}${g.deadline ? ' · до ' + A.fmtDate(g.deadline) : ''}</div></button>`)
        : h`<div class="card empty">Целей пока нет.<br><button class="btn" data-act="gl-open" data-id="0">Добавить цель</button></div>`,
    };
  });
  A.actions['gl-open'] = el => {
    const g = (A._goals || []).find(x => String(x.id) === el.dataset.id) || { id: 0, title: '', current: 0, target: '', unit: '', deadline: '' };
    A.sheet(h`<div style="font-size:18px;font-weight:700">${g.id ? 'Цель' : 'Новая цель'}</div>
      <label><span class="lbl">Название</span><input class="f" id="gl-title" maxlength="80" value="${g.title}" placeholder="Например, Очки клана за сезон"></label>
      <div class="r g10"><label class="f1"><span class="lbl">Сейчас</span><input class="f" id="gl-cur" inputmode="decimal" value="${g.current}"></label><label class="f1"><span class="lbl">Цель</span><input class="f" id="gl-tgt" inputmode="decimal" value="${g.target}"></label><label style="width:84px"><span class="lbl">Единица</span><input class="f" id="gl-unit" maxlength="16" value="${g.unit}" placeholder="очков"></label></div>
      <label><span class="lbl">Срок (необязательно)</span><input class="f" id="gl-dl" type="date" value="${g.deadline || ''}"></label>
      <button class="btn" data-act="gl-save" data-id="${g.id}">Сохранить</button>
      ${g.id ? h`<button class="btn2 danger" data-act="gl-del" data-id="${g.id}">Удалить</button>` : ''}`);
  };
  const gv = id => document.getElementById(id).value;
  A.actions['gl-save'] = async el => {
    await A.api('saveGoal', { id: Number(el.dataset.id) || undefined, title: gv('gl-title'), current: Number(gv('gl-cur').replace(',', '.')), target: Number(gv('gl-tgt').replace(',', '.')), unit: gv('gl-unit'), deadline: gv('gl-dl') || null });
    A.closeSheets(); A.toast('Сохранено'); A.render();
  };
  A.actions['gl-del'] = async el => { if (!(await A.confirm('Удалить цель?'))) return; await A.api('deleteGoal', { id: Number(el.dataset.id) }); A.closeSheets(); A.render(); };
})();
