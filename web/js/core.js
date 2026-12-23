/* ClanBot Mini App — ядро: API, маршрутизация, общие помощники. Без сборщика, обычные скрипты. */
(function () {
  'use strict';
  const tg = window.Telegram && window.Telegram.WebApp;
  const App = (window.App = { tg, me: null, skew: 0, routes: [], actions: {}, inputs: {}, draft: null });

  // ---------- безопасная разметка ----------
  class Safe { constructor(s) { this.s = s; } }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const val = v => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : esc(v));
  App.esc = esc;
  App.raw = s => new Safe(s);
  App.html = (strings, ...vals) => new Safe(strings.reduce((o, s, i) => o + s + (i < vals.length ? val(vals[i]) : ''), ''));

  // ---------- иконки ----------
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3-5.5 6.5-5.5s6 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .6 3.2 2.3 3.5 5"/>',
    chart: '<path d="M4 20v-9M10 20V4M16 20v-6M2 20h20"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4.2 3.9-6.5 8-6.5s7.4 2.3 8 6.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    mega: '<path d="M4 11v2a1 1 0 0 0 1 1h2l5 4V6L7 10H5a1 1 0 0 0-1 1zM16 9a4 4 0 0 1 0 6"/>',
  };
  App.icon = (n, style) => new Safe(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"${style ? ` style="${style}"` : ''}>${ICONS[n] || ''}</svg>`);

  // ---------- даты ----------
  const DOW = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const isoDow = d => { const [y, m, dd] = d.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); return w === 0 ? 7 : w; };
  const daysBetween = (a, b) => { const f = a.split('-').map(Number), t = b.split('-').map(Number); return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(f[0], f[1] - 1, f[2])) / 864e5); };
  const addDays = (d, n) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10); };
  App.DOW = DOW; App.isoDow = isoDow; App.addDays = addDays; App.daysBetween = daysBetween;
  App.today = () => App.me.today;
  App.fmtDate = d => {
    const diff = daysBetween(App.today(), d);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Завтра';
    const [, m, dd] = d.split('-').map(Number);
    return `${DOW[isoDow(d)]}, ${dd} ${MON[m - 1]}`;
  };
  App.fmtDur = sec => {
    const s = Math.max(0, Math.round(sec)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d > 0) return h ? `${d} д ${h} ч` : `${d} д`;
    if (h > 0) return m ? `${h} ч ${m} мин` : `${h} ч`;
    return `${m} мин`;
  };
  App.nowSrv = () => Math.floor(Date.now() / 1000) + App.skew;
  App.cdShort = startsAt => { const d = startsAt - App.nowSrv(); return d > 0 ? App.fmtDur(d) : d > -7200 ? 'идёт' : 'прошло'; };
  App.cd = startsAt => { const d = startsAt - App.nowSrv(); return d > 0 ? `через ${App.fmtDur(d)}` : d > -7200 ? 'идёт сейчас' : 'закончилось'; };
  App.fmtRem = m => (m === 0 ? 'в начале' : m % 1440 === 0 ? `за ${m / 1440} дн` : m % 60 === 0 ? `за ${m / 60} ч` : `за ${m} мин`);
  App.fmtBirthday = b => (b ? b.slice(3, 5) + '.' + b.slice(0, 2) : '');
  App.fmtDateTime = unix => { const d = new Date(unix * 1000); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`; };
  App.initials = label => { const w = String(label || '?').replace(/^@/, '').split(/[\s_]+/).filter(Boolean); return ((w[0] || '?')[0] + (w[1] ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase(); };
  const TINTS = ['#2C4A3B', '#4A3D1F', '#2A3F55', '#4F2A24', '#3C2F52'];
  App.tint = id => TINTS[Math.abs(Number(id) || 0) % TINTS.length];
  App.pctColor = p => (p == null ? 'var(--mu)' : p >= 75 ? 'var(--gr)' : p >= 50 ? 'var(--am)' : 'var(--rd)');
  App.avatar = (label, id, size) => App.html`<div class="avatar" style="background:${App.tint(id)};${size ? `width:${size}px;height:${size}px;font-size:${Math.round(size / 2.7)}px` : ''}" aria-hidden="true">${App.initials(label)}</div>`;

  // ---------- API ----------
  const ERR = {
    UNAUTHORIZED: 'Откройте приложение из Telegram', FORBIDDEN: 'Нет доступа', NOT_FOUND: 'Не найдено',
    INVALID_INPUT: 'Проверьте заполнение полей', BAD_BIRTHDAY: 'Дата рождения в формате ДД.ММ, например 05.03', BAD_DATE: 'Некорректная дата',
    NO_CLAN_CHAT: 'Сначала выполните /setup в клановом чате', BAD_TZ: 'Неизвестный часовой пояс', DM_CLOSED: 'Сначала напишите боту /start в личных сообщениях', INTERNAL: 'Ошибка сервера, попробуйте ещё раз',
  };
  App.api = async (name, body) => {
    const res = await fetch('/api/' + name, { method: 'POST', headers: { Authorization: 'Bearer ' + ((tg && tg.initData) || '') }, body: JSON.stringify(body || {}) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(ERR[j.error] || j.error || 'Ошибка ' + res.status); e.code = j.error; e.status = res.status; throw e; }
    return j;
  };

  // ---------- интерфейс: тосты, окна, подтверждение ----------
  let toastTimer;
  App.toast = msg => {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  };
  App.confirm = msg => new Promise(res => { if (tg && tg.showConfirm) tg.showConfirm(msg, ok => res(!!ok)); else res(window.confirm(msg)); });
  App.sheet = html => {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${val(html)}</div>`;
    bg.addEventListener('click', e => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    return { el: bg, close: () => bg.remove() };
  };
  App.closeSheets = () => document.querySelectorAll('.sheet-bg').forEach(n => n.remove());

  // ---------- маршрутизация ----------
  App.route = (pattern, fn) => {
    const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    App.routes.push({ re, keys, fn });
  };
  App.go = path => { if (location.hash === '#' + path) App.render(); else location.hash = path; };
  const defaultPath = () => (App.me && App.me.role === 'admin' ? '/home' : '/p/home');

  const NAV = {
    admin: [['/home', 'home', 'Главная'], ['/events', 'cal', 'События'], ['/players', 'users', 'Игроки'], ['/stats', 'chart', 'Статистика'], ['/more', 'more', 'Ещё']],
    player: [['/p/home', 'cal', 'Расписание'], ['/p/clan', 'flag', 'Клан'], ['/p/me', 'user', 'Профиль']],
  };

  let renderToken = 0; let lastPath = null;
  App.render = async () => {
    const token = ++renderToken;
    const path = location.hash.slice(1) || defaultPath();
    const root = document.getElementById('view');
    try {
      if (App.me.role === 'guest') { shell({ label: 'ClanBot', title: 'Вас нет в списке', body: App.html`<div class="empty">Напишите любое сообщение в клановом чате и откройте приложение снова.</div>` }); return; }
      if (App.me.role !== 'admin' && !path.startsWith('/p/')) { App.go('/p/home'); return; }
      if (!path.startsWith('/event/')) App.draft = null; // черновик редактора живёт только пока открыт редактор
      let found = null;
      for (const r of App.routes) { const m = r.re.exec(path); if (m) { found = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; } }
      if (!found) { App.go(defaultPath()); return; }
      if (path !== lastPath) root.innerHTML = '<div class="skeleton">Загрузка…</div>';
      const view = await found.r.fn(found.params);
      if (token !== renderToken) return; // пока грузилось, пользователь ушёл на другой экран
      const keepScroll = path === lastPath ? root.scrollTop : 0;
      lastPath = path;
      shell(view);
      root.scrollTop = keepScroll;
      if (view.mounted) view.mounted(root);
    } catch (e) {
      if (token !== renderToken) return;
      shell({ label: 'ClanBot', title: 'Ошибка', body: App.html`<div class="empty">${e.message}${e.code === 'UNAUTHORIZED' ? '' : App.html`<br><button class="btn2" style="margin-top:14px" data-act="reload">Повторить</button>`}</div>` });
    }
  };

  function shell(v) {
    const top = document.getElementById('top'), view = document.getElementById('view'), nav = document.getElementById('nav'), foot = document.getElementById('foot');
    top.innerHTML = val(App.html`<div class="f1"><div class="lbl">${v.label || ''}</div><h1>${v.title || ''}</h1></div>${v.right || ''}`);
    view.innerHTML = val(v.body);
    view.classList.toggle('has-foot', !!v.foot);
    foot.innerHTML = v.foot ? val(v.foot) : '';
    foot.hidden = !v.foot;
    const items = v.nav ? NAV[v.nav] : null;
    nav.hidden = !items;
    nav.innerHTML = items ? items.map(([p, ic, t]) => `<button class="nv${v.active === p ? ' on' : ''}" data-act="go" data-to="${p}"${v.active === p ? ' aria-current="page"' : ''}>${val(App.icon(ic))}${t}</button>`).join('') : '';
    if (tg && tg.BackButton) { if (v.back) { tg.BackButton.show(); App._back = v.back; } else { tg.BackButton.hide(); App._back = null; } }
  }

  // ---------- события ----------
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = App.actions[el.dataset.act];
    if (!fn) return;
    e.preventDefault();
    try { await fn(el, e); } catch (err) { App.toast(err.message || 'Ошибка'); }
  });
  document.addEventListener('change', async e => {
    const el = e.target.closest('[data-change]');
    if (!el) return;
    const fn = App.actions[el.dataset.change];
    try { if (fn) await fn(el, e); } catch (err) { App.toast(err.message || 'Ошибка'); App.render(); }
  });
  document.addEventListener('input', e => {
    const el = e.target.closest('[data-bind]');
    if (!el) return;
    const f = App.inputs[el.dataset.bind];
    if (f) f(el);
    else if (App.draft) App.draft[el.dataset.bind] = el.type === 'checkbox' ? el.checked : el.value;
  });

  App.actions.go = el => App.go(el.dataset.to);
  App.actions.reload = () => App.render();
  App.actions['close-sheet'] = () => App.closeSheets();

  // «живой» обратный отсчёт
  setInterval(() => {
    document.querySelectorAll('[data-cd]').forEach(n => { n.textContent = App.cd(Number(n.dataset.cd)); });
    document.querySelectorAll('[data-cds]').forEach(n => { n.textContent = App.cdShort(Number(n.dataset.cds)); });
  }, 20000);

  // ---------- запуск ----------
  App.boot = async () => {
    if (tg) {
      tg.ready(); tg.expand();
      try { tg.setHeaderColor('#14171A'); tg.setBackgroundColor('#14171A'); } catch (_) { /* старые клиенты */ }
      if (tg.BackButton) tg.BackButton.onClick(() => { if (App._back) App.go(App._back); });
    }
    window.addEventListener('hashchange', App.render);
    try {
      App.me = await App.api('me');
      App.skew = App.me.now - Math.floor(Date.now() / 1000);
    } catch (e) {
      shell({ label: 'ClanBot', title: 'Не удалось войти', body: App.html`<div class="empty">${e.message}</div>` });
      return;
    }
    App.render();
  };
})();
