/* Экраны игрока */
(function () {
  'use strict';
  const A = window.App, h = A.html;
  const P_NAV = (active, v) => Object.assign({ nav: 'player', active, right: A.me.role === 'admin' ? h`<button class="chip btn-chip" data-act="go" data-to="/home">Админка</button>` : '' }, v);
  const $ = id => document.getElementById(id);

  const myChip = e => e.my === 'going' ? h`<span class="chip gr">Пойду</span>` : e.my === 'not_going' ? h`<span class="chip rd">Не смогу</span>` : h`<span class="chip am">Ответить</span>`;

  // ---------- расписание ----------
  A.route('/p/home', async () => {
    const d = await A.api('playerHome');
    A.skew = d.now - Math.floor(Date.now() / 1000);
    const [next, ...others] = d.events;
    // у повторяющихся событий показываем только два ближайших дня, чтобы список не превращался в простыню
    const seen = {}; const rest = others.filter(e => { seen[e.event_id] = (seen[e.event_id] || (next && e.event_id === next.event_id ? 1 : 0)) + 1; return seen[e.event_id] <= 2; });
    const hero = next ? h`<section class="card" style="padding:16px">
        <div class="r sp"><span class="lbl">Ближайшее</span><span class="lbl">${A.fmtDate(next.date)} · ${next.time}</span></div>
        <div style="font-size:20px;font-weight:700;margin-top:8px">${next.title}</div>
        ${next.text ? h`<div class="muted" style="font-size:13px;margin-top:4px;line-height:1.35">${next.text}</div>` : ''}
        <div class="r g8" style="margin-top:10px;align-items:baseline"><span class="muted" style="font-size:13px">До начала</span><span class="hero-time" data-cds="${next.starts_at}">${A.cdShort(next.starts_at)}</span></div>
        <div class="r g10" style="margin-top:14px">
          <button class="btn ${next.my === 'going' ? 'green' : 'btn2'}" style="flex:1" data-act="rsvp" data-occ="${next.occurrence_id}" data-s="going" aria-pressed="${next.my === 'going'}">Пойду</button>
          <button class="btn2" style="flex:1;${next.my === 'not_going' ? 'background:var(--rd-bg);color:var(--rd)' : ''}" data-act="rsvp" data-occ="${next.occurrence_id}" data-s="not_going" aria-pressed="${next.my === 'not_going'}">Не смогу</button>
        </div>
        ${next.recurring ? h`<div class="r sp g12" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--s2)"><div><div class="b" style="font-size:14px">Всегда иду на это событие</div><div class="muted small" style="margin-top:2px;line-height:1.3">Отвечать не нужно, пока не отмените</div></div>
          <input class="sw" type="checkbox" ${next.always ? 'checked' : ''} data-change="always" data-ev="${next.event_id}" aria-label="Всегда иду на это событие"></div>` : ''}
      </section>`
      : h`<div class="card empty">Ближайших событий нет.</div>`;
    const row = e => h`<button class="row" data-act="p-open" data-occ="${e.occurrence_id}">
        <div style="width:92px;flex:none;white-space:nowrap" class="b">${A.fmtDate(e.date)}<div class="muted small" style="font-weight:500">${e.time}</div></div>
        <div class="f1"><div class="b" style="font-size:14px">${e.title}</div><div class="muted small">${e.always && e.my === 'going' ? 'всегда иду' : `идут ${e.going}`}</div></div>${myChip(e)}</button>`;
    A._events = d.events;
    return P_NAV('/p/home', {
      label: `Привет, ${A.me.profile.game_nick || A.me.profile.display_name || 'игрок'}`, title: 'Расписание',
      body: h`${hero}${rest.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Дальше</div>${rest.map(row)}</section>` : ''}
        ${A.me.profile.on_vacation ? h`<div class="card small" style="color:var(--am)">Вы в отпуске до ${A.fmtBirthday(A.me.profile.vacation_until.slice(5))}. Бот вас не беспокоит.</div>` : ''}`,
    });
  });
  A.actions.rsvp = async el => { await A.api('setRsvp', { occurrence_id: Number(el.dataset.occ), status: el.dataset.s }); A.closeSheets(); A.render(); };
  A.actions.always = async el => { await A.api('setAlways', { event_id: Number(el.dataset.ev), on: el.checked }); A.render(); };
  A.actions['p-open'] = el => {
    const e = (A._events || []).find(x => String(x.occurrence_id) === el.dataset.occ); if (!e) return;
    A.sheet(h`<div><div class="lbl">${A.fmtDate(e.date)} · ${e.time}</div><div style="font-size:19px;font-weight:700;margin-top:4px">${e.title}</div>
        <div class="muted small" style="margin-top:4px">Идут ${e.going} · не идут ${e.not_going} · молчат ${e.silent}</div></div>
      <div class="r g10"><button class="btn ${e.my === 'going' ? 'green' : 'btn2'}" style="flex:1" data-act="rsvp" data-occ="${e.occurrence_id}" data-s="going">Пойду</button>
        <button class="btn2" style="flex:1;${e.my === 'not_going' ? 'background:var(--rd-bg);color:var(--rd)' : ''}" data-act="rsvp" data-occ="${e.occurrence_id}" data-s="not_going">Не смогу</button></div>
      ${e.recurring ? h`<label class="r sp g12"><span class="b" style="font-size:14px">Всегда иду на это событие</span><input class="sw" type="checkbox" ${e.always ? 'checked' : ''} data-change="always" data-ev="${e.event_id}"></label>` : ''}
      <button class="btn2" data-act="close-sheet">Закрыть</button>`);
  };

  // ---------- клан ----------
  A.route('/p/clan', async () => {
    const d = await A.api('clanInfo');
    return P_NAV('/p/clan', {
      label: 'Наш клан', title: 'Клан',
      body: h`${d.announcements.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Объявления</div>
          ${d.announcements.map(a => h`<div style="padding:10px 0;border-top:1px solid var(--s2)"><div style="white-space:pre-wrap;font-size:14px;line-height:1.45">${a.pin ? '📌 ' : ''}${a.text}</div>
            <div class="r sp" style="margin-top:8px"><span class="muted small">${A.fmtDate(new Date(a.sent_at * 1000).toISOString().slice(0, 10))}</span>
            ${a.read ? h`<span class="chip gr">Прочитано</span>` : h`<button class="btn sm" data-act="ann-read" data-id="${a.id}">Прочитал</button>`}</div></div>`)}</section>` : ''}
        ${d.goals.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Цели клана</div>
          ${d.goals.map(g => h`<div style="padding:10px 0;border-top:1px solid var(--s2)"><div class="r sp"><span class="b" style="font-size:14px">${g.title}</span><span class="b" style="color:${g.pct >= 100 ? 'var(--gr)' : 'var(--am)'}">${g.pct}%</span></div>
            <div class="pbar" style="margin:8px 0 5px"><i style="width:${g.pct}%;${g.pct >= 100 ? 'background:var(--gr)' : ''}"></i></div>
            <div class="muted small">${new Intl.NumberFormat('ru-RU').format(g.current)} из ${new Intl.NumberFormat('ru-RU').format(g.target)}${g.unit ? ' ' + g.unit : ''}${g.deadline ? ' · до ' + A.fmtDate(g.deadline) : ''}</div></div>`)}</section>` : ''}
        ${d.rules_text ? h`<section class="card"><div class="lbl">Правила клана</div><div style="white-space:pre-wrap;font-size:14px;line-height:1.5;color:var(--tx2);margin-top:8px">${d.rules_text}</div></section>`
          : h`<div class="card empty">Правила клана ещё не заданы.</div>`}
        ${d.birthdays.length ? h`<section class="card pad0"><div class="lbl" style="padding:10px 0 4px">Ближайшие дни рождения</div>
          ${d.birthdays.map(b => h`<div class="row" style="cursor:default"><div class="avatar" style="background:var(--am-bg);color:var(--am)" aria-hidden="true">${A.icon('cal')}</div>
            <div class="f1"><div class="b" style="font-size:14px">${b.label}</div><div class="muted small">${A.fmtBirthday(b.birthday)} · ${b.in_days === 0 ? 'сегодня' : b.in_days === 1 ? 'завтра' : `через ${b.in_days} дн.`}</div></div></div>`)}</section>` : ''}`,
    });
  });

  A.actions['ann-read'] = async el => { await A.api('ackAnnouncement', { id: Number(el.dataset.id) }); A.toast('Отмечено'); A.render(); };

  // ---------- профиль игрока (только чтение, кроме отпуска, дня рождения и личных напоминаний) ----------
  const kv = (k, v) => h`<div class="r sp" style="padding:9px 0;border-top:1px solid var(--s2);font-size:14px"><span class="muted">${k}</span><span class="b">${v}</span></div>`;
  A.route('/p/me', async () => {
    A.me = await A.api('me');
    const p = A.me.profile;
    const name = p.game_nick || p.display_name || p.label;
    return P_NAV('/p/me', {
      label: 'Это вы', title: 'Профиль',
      body: h`<section class="card" style="padding:14px 14px 6px">
          <div class="r g12" style="padding-bottom:12px">${A.avatar(name, p.user_id, 52)}<div><div style="font-size:20px;font-weight:800">${name}</div><div class="muted" style="font-size:13px;margin-top:2px">${p.username ? '@' + p.username : ''}</div></div></div>
          ${kv('Должность', p.position || '—')}${kv('В клане с', (p.joined_on || p.joined_at) ? new Date(p.joined_on ? p.joined_on + 'T12:00:00' : p.joined_at * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '—')}
          <div class="muted small" style="padding:10px 0 8px;border-top:1px solid var(--s2);line-height:1.35">Ник и должность заполняет админ клана</div>
        </section>
        <section class="card col g10"><span class="lbl">День рождения</span>
          <div class="r g10"><label style="width:132px"><span class="lbl">ДД.ММ</span><input class="f" id="me-bd" inputmode="numeric" maxlength="5" value="${A.fmtBirthday(p.birthday)}" placeholder="05.03"></label>
            <label class="r g10 f1" style="margin-top:22px"><input class="sw" id="me-bdpub" type="checkbox" ${p.birthday_public ? 'checked' : ''}><span style="font-size:13px;line-height:1.3">Поздравлять в чате</span></label></div>
          <button class="btn2 sm" data-act="me-bd-save">Сохранить</button></section>
        <section class="card pad0">
          <div class="r sp g12" style="padding:11px 0"><div><div class="b" style="font-size:14px">Я в отпуске</div><div class="muted small" style="margin-top:2px;line-height:1.3">Бот не пингует вас и не считает пропуски</div></div>
            <input class="sw" type="checkbox" ${p.vacation_until && p.on_vacation ? 'checked' : ''} data-change="vac-toggle" aria-label="Я в отпуске"></div>
          ${p.on_vacation ? h`<div style="padding:0 0 12px;border-top:1px solid var(--s2)"><label><span class="lbl" style="display:block;margin-top:10px">Вернусь</span><input class="f" id="me-vac" type="date" value="${p.vacation_until}" data-change="vac-date"></label></div>` : ''}
          <div class="r sp g12" style="padding:11px 0;border-top:1px solid var(--s2)"><div><div class="b" style="font-size:14px">Напоминания в личку</div><div class="muted small" style="margin-top:2px;line-height:1.3">${p.dm_open ? 'Только о событиях, на которые вы идёте' : 'Сначала напишите боту /start в личных сообщениях'}</div></div>
            <input class="sw" type="checkbox" ${p.dm_reminders ? 'checked' : ''} data-change="dm-toggle" aria-label="Напоминания в личку"></div>
        </section>`,
    });
  });
  A.actions['me-bd-save'] = async () => {
    await A.api('setBirthday', { birthday: $('me-bd').value.trim() || null, public: $('me-bdpub').checked });
    A.toast('Сохранено'); A.render();
  };
  A.actions['vac-toggle'] = async el => { await A.api('setVacation', { until: el.checked ? A.addDays(A.today(), 7) : null }); A.render(); };
  A.actions['vac-date'] = async el => { if (!el.value) return; await A.api('setVacation', { until: el.value }); A.render(); };
  A.actions['dm-toggle'] = async el => { await A.api('setDm', { on: el.checked }); A.render(); };
})();
