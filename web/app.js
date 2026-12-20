// ============================================================
// Config & State
// ============================================================
const tg = window.Telegram.WebApp;
tg.ready();
tg.expand();

const state = { chats: [], events: [], countdowns: [], rules: [] };
const DAY_NAMES = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

// ============================================================
// Utilities
// ============================================================
let toastTimer;
function toast(msg, type = 'info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show' + (type === 'error' ? ' error' : type === 'success' ? ' success' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function showLoading() { document.getElementById('loading').classList.remove('hidden'); }
function hideLoading() { document.getElementById('loading').classList.add('hidden'); }
function confirmDialog(msg) {
  return new Promise(resolve => {
    if (tg.showPopup) {
      tg.showPopup({
        title: 'Подтверждение', message: msg,
        buttons: [
          { type: 'cancel', text: 'Отмена' },
          { type: 'destructive', text: 'Удалить', id: 'ok' },
        ],
      }, id => resolve(id === 'ok'));
    } else if (tg.showConfirm) {
      tg.showConfirm(msg, ok => resolve(ok));
    } else {
      resolve(confirm(msg));
    }
  });
}
async function apiCall(name, input) {
  const res = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (tg.initData || '') },
    body: JSON.stringify(input || {}),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || ('HTTP ' + res.status));
  }
  return res.json();
}

// ============================================================
// Rendering — Events
// ============================================================
function parseDays(json) { try { return JSON.parse(json || '[]'); } catch { return []; } }

function scheduleSummary(ev) {
  const t = ev.schedule_type;
  if (t === 'daily') return 'Ежедневно';
  if (t === 'weekdays') return 'По будням';
  if (t === 'weekends') return 'По выходным';
  if (t === 'weekly') {
    const d = parseDays(ev.schedule_days);
    return d.length ? 'По ' + d.map(x => DAY_NAMES[x-1]).join(', ') : 'По дням недели';
  }
  if (t === 'once') return `Разово ${ev.once_date || ''}`;
  if (t === 'range') return `${ev.start_date || '?'} — ${ev.end_date || '?'}`;
  return '';
}

function renderEventCard(ev) {
  const chatOpts = state.chats.map(c =>
    `<option value="${c.chat_id}" ${c.chat_id === ev.chat_id ? 'selected' : ''}>${esc(c.title || ('chat ' + c.chat_id))}</option>`
  ).join('');
  const daysArr = parseDays(ev.schedule_days);
  const daysHtml = [1,2,3,4,5,6,7].map(d =>
    `<label class="day-chip ${daysArr.includes(d) ? 'checked' : ''}"><input type="checkbox" class="ev-day" value="${d}" ${daysArr.includes(d) ? 'checked' : ''}>${DAY_NAMES[d-1]}</label>`
  ).join('');
  const remindersHtml = (ev.reminders || []).map(r => `
    <div class="reminder-row">
      <label style="flex:0 0 auto;margin:0;">За <input type="number" class="rem-minutes" min="0" max="10080" value="${r.minutes_before || 0}"></label>
      <label style="flex:1;min-width:120px;margin:0;">Текст <input type="text" class="rem-text" placeholder="Необязательно" value="${esc(r.text_override || '')}"></label>
      <label class="checkbox-row" style="margin:0;padding-top:22px;"><input type="checkbox" class="rem-enabled" ${r.enabled ? 'checked' : ''}> Вкл</label>
      <button class="btn btn-icon btn-danger btn-remove-reminder" style="margin-top:22px;">✕</button>
    </div>
  `).join('');
  const type = ev.schedule_type || 'daily';

  return `
    <div class="card ${ev.enabled ? '' : 'disabled'}" data-event-id="${ev.id || ''}">
      <div class="card-summary">
        <span class="card-summary-icon">📅</span>
        <div style="flex:1;min-width:0;">
          <div class="card-summary-title">${esc(ev.title) || 'Новое событие'}</div>
          <div class="card-summary-meta">${scheduleSummary(ev)}</div>
        </div>
        <label class="switch">
          <input type="checkbox" class="ev-enabled" ${ev.enabled ? 'checked' : ''}>
          <span class="switch-slider"></span>
        </label>
        <span class="card-chevron">▼</span>
      </div>
      <div class="card-body">
        <label>Название</label>
        <input type="text" class="ev-title" placeholder="Название события" value="${esc(ev.title)}">
        <label>Текст напоминания</label>
        <textarea class="ev-text" placeholder="Текст, который увидит клан">${esc(ev.text || '')}</textarea>
        <div class="row">
          <label>Расписание
            <select class="ev-type">
              <option value="daily" ${type === 'daily' ? 'selected' : ''}>Ежедневно</option>
              <option value="weekdays" ${type === 'weekdays' ? 'selected' : ''}>По будням</option>
              <option value="weekends" ${type === 'weekends' ? 'selected' : ''}>По выходным</option>
              <option value="weekly" ${type === 'weekly' ? 'selected' : ''}>По дням недели</option>
              <option value="once" ${type === 'once' ? 'selected' : ''}>Разово</option>
              <option value="range" ${type === 'range' ? 'selected' : ''}>Период (от–до)</option>
            </select>
          </label>
          <label>Время (UTC+6)
            <input type="time" class="ev-time" value="${esc(ev.schedule_time || '20:00')}">
          </label>
        </div>
        <div class="ev-days-block" style="display:${type === 'weekly' ? 'block' : 'none'}">
          <label>Дни недели</label><div class="days">${daysHtml}</div>
        </div>
        <div class="ev-once-block" style="display:${type === 'once' ? 'block' : 'none'}">
          <label>Дата</label><input type="date" class="ev-once-date" value="${esc(ev.once_date || '')}">
        </div>
        <div class="ev-range-block" style="display:${type === 'range' ? 'block' : 'none'}">
          <div class="row">
            <label>Начало <input type="date" class="ev-start-date" value="${esc(ev.start_date || '')}"></label>
            <label>Конец <input type="date" class="ev-end-date" value="${esc(ev.end_date || '')}"></label>
          </div>
          <p style="font-size:12px;color:var(--hint);margin:6px 0 0;">Время выше — время начала в первый день. Напоминания сработают относительно начала.</p>
        </div>
        <label>Чат</label>
        <select class="ev-chat">${chatOpts || '<option value="">— нет чатов —</option>'}</select>
        <div class="reminders-section">
          <h4>Напоминания</h4>
          <div class="reminders-list">${remindersHtml || '<div class="empty" style="padding:12px;font-size:13px;">Напоминаний нет</div>'}</div>
          <div class="reminder-presets">
            <button class="preset-btn" data-preset="0">0 мин</button>
            <button class="preset-btn" data-preset="5">5 мин</button>
            <button class="preset-btn" data-preset="15">15 мин</button>
            <button class="preset-btn" data-preset="30">30 мин</button>
            <button class="preset-btn" data-preset="60">1 час</button>
            <button class="preset-btn" data-preset="1440">1 день</button>
          </div>
          <button class="btn btn-small btn-secondary btn-add-reminder">+ Напоминание</button>
        </div>
        <div class="actions">
          <button class="btn btn-primary btn-save-event">💾 Сохранить</button>
          <button class="btn btn-secondary btn-send-now">📨 Отправить</button>
          <button class="btn btn-danger btn-delete-event">🗑 Удалить</button>
        </div>
      </div>
    </div>
  `;
}

function renderEvents() {
  const root = document.getElementById('events-list');
  const addBtn = document.getElementById('btn-add-event');
  if (state.chats.length === 0) {
    root.innerHTML = '<div class="empty"><div class="empty-icon">💬</div>Сначала добавь бота в клановый чат и напиши там /start.</div>';
    addBtn.style.display = 'none';
    return;
  }
  addBtn.style.display = '';
  if (state.events.length === 0) {
    root.innerHTML = '<div class="empty"><div class="empty-icon">📅</div>Событий пока нет.<br>Нажми «+ Новое событие».</div>';
    return;
  }
  root.innerHTML = state.events.map(renderEventCard).join('');
}

// ============================================================
// Rendering — Rules
// ============================================================
function renderRules() {
  const root = document.getElementById('rules-list');
  if (state.chats.length === 0) {
    root.innerHTML = '<div class="empty"><div class="empty-icon">📜</div>Сначала добавь бота в клановый чат и напиши там /start.</div>';
    return;
  }
  root.innerHTML = state.chats.map(c => {
    const row = state.rules.find(r => r.chat_id === c.chat_id);
        const threadInfo = c.thread_id
      ? `📌 Тема #${c.thread_id}`
      : '📍 Общий поток';
    return `
      <div class="card" data-chat-id="${c.chat_id}">
        <div class="card-header">
          <h3 class="card-title">${esc(c.title || ('chat ' + c.chat_id))}</h3>
          <span style="font-size:11px;color:var(--hint);white-space:nowrap;">${threadInfo}</span>
        </div>
        <p style="font-size:11px;color:var(--hint);margin:0 0 8px;">Чтобы изменить — напиши <b>/settopic</b> в нужной теме группы (или в общем потоке, чтобы сбросить).</p>
        <label>Текст правил</label>
        <textarea class="rules-text" placeholder="Правила клана">${esc(row ? row.text : '')}</textarea>
        <div class="actions"><button class="btn btn-primary btn-save-rules">💾 Сохранить правила</button></div>
      </div>`;
  }).join('');
}

// ============================================================
// Rendering — Countdowns
// ============================================================
function renderCountdowns() {
  const root = document.getElementById('countdowns-list');
  const addBtn = document.getElementById('btn-add-countdown');
  if (state.chats.length === 0) {
    root.innerHTML = '<div class="empty"><div class="empty-icon">💬</div>Сначала добавь бота в клановый чат и напиши там /start.</div>';
    addBtn.style.display = 'none';
    return;
  }
  addBtn.style.display = '';
  if (state.countdowns.length === 0) {
    root.innerHTML = '<div class="empty"><div class="empty-icon">⏳</div>Счётчиков нет.<br>Нажми «+ Новый счётчик».</div>';
    return;
  }
  root.innerHTML = state.countdowns.map(cd => {
    const chatOpts = state.chats.map(c =>
      `<option value="${c.chat_id}" ${c.chat_id === cd.chat_id ? 'selected' : ''}>${esc(c.title || ('chat ' + c.chat_id))}</option>`
    ).join('');
    return `
      <div class="card" data-countdown-id="${cd.id}">
        <div class="card-header"><input type="text" class="cd-title" placeholder="Название" value="${esc(cd.title)}" style="margin:0;font-weight:600;"></div>
        <div class="row">
          <label>Дата <input type="date" class="cd-date" value="${esc(cd.target_date)}"></label>
          <label>Чат <select class="cd-chat">${chatOpts || '<option value="">— нет чатов —</option>'}</select></label>
        </div>
        <label class="checkbox-row"><input type="checkbox" class="cd-enabled" ${cd.enabled ? 'checked' : ''}> Вкл</label>
        <div class="actions">
          <button class="btn btn-primary btn-save-countdown">💾 Сохранить</button>
          <button class="btn btn-danger btn-delete-countdown">🗑 Удалить</button>
        </div>
      </div>`;
  }).join('');
}

// ============================================================
// Data loading
// ============================================================
async function loadAll() {
  showLoading();
  try {
    const data = await apiCall('getAdminData');
    state.chats = data.chats || [];
    state.events = data.events || [];
    state.countdowns = data.countdowns || [];
    state.rules = data.rules || [];
    renderAll();
  } catch (e) {
    toast('Ошибка загрузки: ' + (e.message || e.type), 'error');
  } finally { hideLoading(); }
}
function renderAll() { renderEvents(); renderRules(); renderCountdowns(); }

// ============================================================
// Save event
// ============================================================
async function saveEventCard(card) {
  const evId = card.dataset.eventId;
  const title = card.querySelector('.ev-title').value.trim();
  const text = card.querySelector('.ev-text').value;
  const type = card.querySelector('.ev-type').value;
  const time = card.querySelector('.ev-time').value;
  const enabled = card.querySelector('.ev-enabled').checked;
  const chatId = card.querySelector('.ev-chat').value;
  const onceDate = card.querySelector('.ev-once-date').value;
  const startDate = card.querySelector('.ev-start-date')?.value || '';
  const endDate = card.querySelector('.ev-end-date')?.value || '';
  const days = Array.from(card.querySelectorAll('.ev-day:checked')).map(cb => Number(cb.value));
  const reminders = Array.from(card.querySelectorAll('.reminder-row')).map(row => ({
    minutes_before: Number(row.querySelector('.rem-minutes').value || 0),
    text_override: row.querySelector('.rem-text').value,
    enabled: row.querySelector('.rem-enabled').checked,
  }));

  if (!title) return toast('Введите название события', 'error');
  if (!chatId) return toast('Нет чата — добавь бота в группу', 'error');
  if (type !== 'range' && !time) return toast('Укажи время', 'error');
  if (type === 'weekly' && days.length === 0) return toast('Отметь хотя бы один день', 'error');
  if (type === 'once' && !onceDate) return toast('Укажи дату', 'error');
  if (type === 'range') {
    if (!startDate) return toast('Укажи дату начала', 'error');
    if (!endDate) return toast('Укажи дату окончания', 'error');
    if (endDate < startDate) return toast('Конец раньше начала', 'error');
  }

  try {
    await apiCall('saveEvent', {
      id: evId ? Number(evId) : null,
      chat_id: Number(chatId),
      title, text, schedule_type: type,
      schedule_days: days,
      schedule_time: time || '00:00',
      once_date: type === 'once' ? onceDate : '',
      start_date: type === 'range' ? startDate : '',
      end_date: type === 'range' ? endDate : '',
      enabled, reminders,
    });
    toast('Событие сохранено', 'success');
    await loadAll();
  } catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
}

// ============================================================
// Delegated click handlers
// ============================================================
document.addEventListener('click', async (e) => {
  const t = e.target;

  if (t.classList.contains('tab')) {
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    document.querySelectorAll('.tab-content').forEach(x => x.classList.remove('active'));
    document.getElementById('tab-' + t.dataset.tab).classList.add('active');
    return;
  }

  const summary = t.closest('.card-summary');
  if (summary && !t.closest('.switch')) {
    summary.closest('.card').classList.toggle('expanded');
    return;
  }

  if (t.id === 'btn-add-event') {
    state.events.unshift({
      id: null, chat_id: state.chats[0]?.chat_id || null,
      title: '', text: '', schedule_type: 'daily', schedule_days: '[]',
      schedule_time: '20:00', once_date: '', start_date: '', end_date: '',
      enabled: 1, reminders: [{ minutes_before: 0, text_override: '', enabled: 1 }],
    });
    renderEvents();
    const first = document.querySelector('#events-list .card');
    first?.classList.add('expanded');
    first?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  if (t.classList.contains('btn-add-reminder') || t.classList.contains('preset-btn')) {
    const card = t.closest('.card');
    const list = card.querySelector('.reminders-list');
    const empty = list.querySelector('.empty');
    if (empty) empty.remove();
    const minutes = t.classList.contains('preset-btn') ? Number(t.dataset.preset) : 10;
    const row = document.createElement('div');
    row.className = 'reminder-row';
    row.innerHTML = `
      <label style="flex:0 0 auto;margin:0;">За <input type="number" class="rem-minutes" min="0" max="10080" value="${minutes}"></label>
      <label style="flex:1;min-width:120px;margin:0;">Текст <input type="text" class="rem-text" placeholder="Необязательно"></label>
      <label class="checkbox-row" style="margin:0;padding-top:22px;"><input type="checkbox" class="rem-enabled" checked> Вкл</label>
      <button class="btn btn-icon btn-danger btn-remove-reminder" style="margin-top:22px;">✕</button>`;
    list.appendChild(row);
    return;
  }
  if (t.classList.contains('btn-remove-reminder')) { t.closest('.reminder-row').remove(); return; }
  if (t.classList.contains('btn-save-event')) { await saveEventCard(t.closest('.card')); return; }

  if (t.classList.contains('btn-send-now')) {
    const card = t.closest('.card');
    const id = Number(card.dataset.eventId);
    if (!id) return toast('Сначала сохрани событие', 'error');
    try { await apiCall('sendReminderNow', { id }); toast('Отправлено в чат', 'success'); }
    catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
    return;
  }

  if (t.classList.contains('btn-delete-event')) {
    const card = t.closest('.card');
    const id = Number(card.dataset.eventId);
    if (!id) { await loadAll(); return; }
    if (!(await confirmDialog('Удалить событие и все его напоминания?'))) return;
    try { await apiCall('deleteEvent', { id }); toast('Удалено', 'success'); await loadAll(); }
    catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
    return;
  }

  if (t.classList.contains('btn-save-rules')) {
    const card = t.closest('.card');
    const chatId = Number(card.dataset.chatId);
    const text = card.querySelector('.rules-text').value;
    try { await apiCall('saveRules', { chat_id: chatId, text }); toast('Правила сохранены', 'success'); }
    catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
    return;
  }

  if (t.id === 'btn-add-countdown') {
    state.countdowns.unshift({ id: null, chat_id: state.chats[0]?.chat_id || null, title: '', target_date: '', enabled: 1 });
    renderCountdowns();
    document.querySelector('#countdowns-list .card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  if (t.classList.contains('btn-save-countdown')) {
    const card = t.closest('.card');
    const id = card.dataset.countdownId;
    const title = card.querySelector('.cd-title').value.trim();
    const date = card.querySelector('.cd-date').value;
    const chatId = card.querySelector('.cd-chat').value;
    const enabled = card.querySelector('.cd-enabled').checked;
    if (!title || !date || !chatId) return toast('Заполни название, дату и чат', 'error');
    try {
      await apiCall('saveCountdown', {
        id: id ? Number(id) : null, chat_id: Number(chatId),
        title, target_date: date, enabled,
      });
      toast('Счётчик сохранён', 'success'); await loadAll();
    } catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
    return;
  }

  if (t.classList.contains('btn-delete-countdown')) {
    const card = t.closest('.card');
    const id = Number(card.dataset.countdownId);
    if (!id) return;
    if (!(await confirmDialog('Удалить счётчик?'))) return;
    try { await apiCall('deleteCountdown', { id }); toast('Удалено', 'success'); await loadAll(); }
    catch (e) { toast('Ошибка: ' + (e.message || e.type), 'error'); }
    return;
  }
});

// ============================================================
// Change handlers
// ============================================================
document.addEventListener('change', (e) => {
  if (e.target.classList.contains('ev-type')) {
    const card = e.target.closest('.card');
    const type = e.target.value;
    card.querySelector('.ev-days-block').style.display = type === 'weekly' ? 'block' : 'none';
    card.querySelector('.ev-once-block').style.display = type === 'once' ? 'block' : 'none';
    card.querySelector('.ev-range-block').style.display = type === 'range' ? 'block' : 'none';
  }
  if (e.target.classList.contains('ev-day')) {
    e.target.closest('.day-chip').classList.toggle('checked', e.target.checked);
  }
  if (e.target.classList.contains('ev-enabled')) {
    e.target.closest('.card').classList.toggle('disabled', !e.target.checked);
  }
});

loadAll();