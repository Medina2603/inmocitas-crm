/* ===========================================================================
   app.js — Controlador principal de la SPA.
   Estado en memoria, enrutador de vistas y render de cada pantalla.
   =========================================================================== */
(() => {
  const { $, $$, toast, openModal, closeModal, confirm } = UI;

  const state = {
    appointments: [],
    settings: {},
    view: 'dashboard',
    calMode: 'mes', // dia | semana | mes
    calCursor: new Date(),
    search: '',
    filter: 'todas',
    editingId: null,
    agent: { enabled: false, reachable: false, model: '', messages: [], busy: false },
    authEnabled: false,
  };

  const META = {
    dashboard: { title: 'Dashboard', sub: '' },
    calendar: { title: 'Calendario', sub: 'Vista de tus visitas' },
    appointments: { title: 'Visitas', sub: 'Todas tus visitas' },
    clients: { title: 'Clientes', sub: 'Negocios en tu cartera' },
    reminders: { title: 'Recordatorios', sub: 'Acciones que requieren tu atención' },
    settings: { title: 'Configuración', sub: 'Correo y respaldos' },
    agent: { title: 'Asistente', sub: 'Agenda y actualiza visitas escribiendo' },
  };

  /* ============================ CARGA DE DATOS =========================== */
  async function loadAll() {
    try {
      [state.appointments, state.settings] = await Promise.all([API.list(), API.getSettings()]);
    } catch (e) {
      toast('error', e.message);
      state.appointments = state.appointments || [];
    }
    refreshChrome();
  }

  function refreshChrome() {
    const s = state.settings || {};
    $('#user-name').textContent = s.advisor_name || 'Asesor';
    $('#user-email').textContent = s.advisor_email || s.smtp_user || 'Sin correo';
    $('#user-avatar').textContent = UI.initials(s.advisor_name || 'Asesor comercial');
    $('#nav-count-citas').textContent = state.appointments.length;
    $('#nav-count-rem').textContent = reminderItems().length;
  }

  /* ============================== DERIVADOS ============================== */
  const isActive = (a) => a.status === 'pendiente' || a.status === 'confirmada';
  /** Nombre principal de una visita: el negocio, o la persona si no hay negocio. */
  const label = (a) => a.business_name || a.client_name;
  /** Línea secundaria: la persona de contacto cuando el negocio es el título. */
  const contactLine = (a) => (a.business_name ? a.client_name : '');
  const today = () => UI.todayStr();

  function todays() {
    return state.appointments.filter((a) => a.date === today());
  }
  function upcoming() {
    return state.appointments
      .filter((a) => isActive(a) && a.date >= today())
      .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  }
  function pendingClients() {
    return state.appointments.filter((a) => isActive(a) && !a.contacted);
  }
  function completed() {
    return state.appointments.filter((a) => a.status === 'completada');
  }

  function reminderItems() {
    const now = new Date();
    const items = [];
    for (const a of state.appointments) {
      if (!isActive(a)) continue;
      const target = new Date(`${a.date}T${a.time}:00`);
      const hrs = (target - now) / 3600000;
      if (hrs < 0) continue;
      if (!a.contacted && hrs <= 26) items.push({ a, kind: 'call', hrs });
      else if (hrs <= 24) items.push({ a, kind: 'soon', hrs });
    }
    return items.sort((x, y) => x.hrs - y.hrs);
  }

  /* ============================== ENRUTADOR ============================= */
  function go(view) {
    state.view = view;
    $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
    $('#pageTitle').textContent = META[view].title;
    closeSidebar();
    render();
  }

  function render() {
    const v = $('#view');
    v.classList.remove('fade-in');
    void v.offsetWidth;
    v.classList.add('fade-in');
    ({
      dashboard: renderDashboard,
      calendar: renderCalendar,
      appointments: renderAppointments,
      clients: renderClients,
      reminders: renderReminders,
      settings: renderSettings,
      agent: renderAgent,
    })[state.view]();
  }

  /* ============================== DASHBOARD ============================= */
  function renderDashboard() {
    const now = new Date();
    const greet =
      now.getHours() < 12 ? 'Buenos días' : now.getHours() < 19 ? 'Buenas tardes' : 'Buenas noches';
    const name = (state.settings.advisor_name || 'Asesor').split(' ')[0];
    $('#pageSub').textContent = UI.fmtDate(today());

    const stats = [
      {
        k: 'Visitas de hoy',
        v: todays().length,
        color: 'var(--info)',
        bg: 'var(--info-bg)',
        ico: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
      },
      {
        k: 'Próximas visitas',
        v: upcoming().length,
        color: 'var(--navy)',
        bg: 'var(--accent-soft)',
        ico: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
      },
      {
        k: 'Clientes pendientes',
        v: pendingClients().length,
        color: 'var(--warn)',
        bg: 'var(--warn-bg)',
        ico: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
      },
      {
        k: 'Visitas realizadas',
        v: completed().length,
        color: 'var(--success)',
        bg: 'var(--success-bg)',
        ico: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/>',
      },
    ];

    const next = upcoming().slice(0, 6);

    $('#view').innerHTML = `
      <div style="display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:14px;margin-bottom:22px">
        <div>
          <h1 style="font-size:25px;font-weight:750;letter-spacing:-.6px">${greet}, ${UI.escape(name)} 👋</h1>
          <p class="muted" style="margin-top:4px">Esto es lo que tienes en tu agenda hoy.</p>
        </div>
        <button class="btn btn-primary" onclick="App.openForm()">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Nueva visita
        </button>
      </div>

      <div class="grid-stats" style="margin-bottom:22px">
        ${stats
          .map(
            (s) => `
          <div class="stat">
            <div class="stat-ico" style="background:${s.bg};color:${s.color}">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${s.ico}</svg>
            </div>
            <div class="stat-val">${s.v}</div>
            <div class="stat-lbl">${s.k}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-pad" style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border)">
            <div class="section-title">Próximas visitas</div>
            <button class="chip" onclick="App.go('appointments')">Ver todas</button>
          </div>
          <div>
            ${next.length ? next.map((a, i) => agendaRow(a, i)).join('') : emptyState('No tienes visitas próximas', 'Agenda una nueva visita para empezar.')}
          </div>
        </div>

        <div class="card card-pad">
          <div class="section-title" style="margin-bottom:14px">Por contactar</div>
          ${
            pendingClients().length
              ? pendingClients()
                  .slice(0, 5)
                  .map(
                    (a) => `
            <div style="display:flex;align-items:center;gap:11px;padding:9px 0;border-bottom:1px solid var(--border)">
              <div class="avatar" style="width:32px;height:32px;font-size:12px;background:var(--warn)">${UI.initials(label(a))}</div>
              <div style="min-width:0;flex:1">
                <div style="font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape(label(a))}</div>
                <div class="cell-sub">${UI.fmtDateShort(a.date)} · ${UI.fmtTime(a.time)}</div>
              </div>
              <button class="mini-btn ok" title="Marcar contactado" onclick="App.markContacted(${a.id},true)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              </button>
            </div>`
                  )
                  .join('')
              : `<p class="muted" style="font-size:13.5px">Todos los negocios próximos ya fueron contactados. ✅</p>`
          }
        </div>
      </div>`;
  }

  function agendaRow(a, i) {
    const colors = {
      pendiente: 'var(--warn)',
      confirmada: 'var(--info)',
      completada: 'var(--success)',
      cancelada: 'var(--muted-fg)',
    };
    return `
      <div class="agenda-row list-item-in" style="animation-delay:${i * 40}ms;cursor:pointer" onclick="App.detail(${a.id})">
        <div class="agenda-time">${UI.fmtTime(a.time)}</div>
        <div class="agenda-bar" style="background:${colors[a.status]}"></div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape(label(a))}</div>
          <div class="cell-sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape([contactLine(a), a.address].filter(Boolean).join(' · ')) || 'Sin dirección'}</div>
        </div>
        <div style="text-align:right">
          ${UI.statusBadge(a.status)}
          <div class="cell-sub" style="margin-top:3px">${UI.relative(a.date, a.time)}</div>
        </div>
      </div>`;
  }

  /* ============================== CALENDARIO ============================ */
  function renderCalendar() {
    $('#pageSub').textContent = META.calendar.sub;
    const head = `
      <div class="toolbar">
        <div style="display:flex;gap:6px">
          ${['dia', 'semana', 'mes'].map((m) => `<button class="chip ${state.calMode === m ? 'active' : ''}" onclick="App.setCalMode('${m}')">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}
        </div>
        <div class="spacer"></div>
        <button class="icon-btn" onclick="App.calNav(-1)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="15 18 9 12 15 6"/></svg></button>
        <button class="chip" onclick="App.calToday()">Hoy</button>
        <button class="icon-btn" onclick="App.calNav(1)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="9 18 15 12 9 6"/></svg></button>
        <div style="font-weight:700;font-size:15px;margin-left:8px;min-width:160px" id="calLabel"></div>
      </div>`;

    let body = '';
    if (state.calMode === 'mes') body = monthView();
    else if (state.calMode === 'semana') body = listView(weekDays());
    else body = listView([state.calCursor]);

    $('#view').innerHTML = head + body;
    setCalLabel();
  }

  function setCalLabel() {
    const c = state.calCursor;
    let label = '';
    if (state.calMode === 'mes')
      label = `${UI.MON[c.getMonth()][0].toUpperCase() + UI.MON[c.getMonth()].slice(1)} ${c.getFullYear()}`;
    else if (state.calMode === 'dia') label = UI.fmtDate(dateKey(c));
    else {
      const days = weekDays();
      label = `${days[0].getDate()} – ${days[6].getDate()} ${UI.MON[days[6].getMonth()].slice(0, 3)}`;
    }
    const el = $('#calLabel');
    if (el) el.textContent = label;
  }

  const dateKey = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  function weekDays() {
    const c = new Date(state.calCursor);
    const day = c.getDay();
    const monday = new Date(c);
    monday.setDate(c.getDate() - ((day + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return d;
    });
  }

  function monthView() {
    const c = state.calCursor;
    const first = new Date(c.getFullYear(), c.getMonth(), 1);
    const startOffset = (first.getDay() + 6) % 7; // lunes = 0
    const start = new Date(first);
    start.setDate(1 - startOffset);
    const cells = Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
    const dows = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

    return `<div class="cal-grid">
      ${dows.map((d) => `<div class="cal-dow">${d}</div>`).join('')}
      ${cells
        .map((d) => {
          const key = dateKey(d);
          const inMonth = d.getMonth() === c.getMonth();
          const isToday = key === today();
          const evs = state.appointments
            .filter((a) => a.date === key)
            .sort((x, y) => x.time.localeCompare(y.time));
          return `<div class="cal-cell ${inMonth ? '' : 'muted'} ${isToday ? 'today' : ''}">
          <div class="cal-num">${d.getDate()}</div>
          ${evs
            .slice(0, 3)
            .map(
              (a) =>
                `<div class="cal-event ev-${a.status}" onclick="App.detail(${a.id})">${UI.fmtTime(a.time).replace(' a.m.', '').replace(' p.m.', '')} ${UI.escape(label(a).split(' ').slice(0, 2).join(' '))}</div>`
            )
            .join('')}
          ${evs.length > 3 ? `<div class="cell-sub" style="font-size:11px">+${evs.length - 3} más</div>` : ''}
        </div>`;
        })
        .join('')}
    </div>`;
  }

  function listView(days) {
    const blocks = days.map((d) => {
      const key = dateKey(d);
      const evs = state.appointments
        .filter((a) => a.date === key)
        .sort((x, y) => x.time.localeCompare(y.time));
      return `
        <div class="card" style="margin-bottom:14px">
          <div class="card-pad" style="border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
            <div class="section-title">${UI.fmtDate(key)}${key === today() ? ' <span class="badge b-confirmada" style="margin-left:8px">Hoy</span>' : ''}</div>
            <span class="cell-sub">${evs.length} visita${evs.length === 1 ? '' : 's'}</span>
          </div>
          ${evs.length ? evs.map((a, i) => agendaRow(a, i)).join('') : `<div class="empty" style="padding:28px">Sin visitas este día</div>`}
        </div>`;
    });
    return blocks.join('');
  }

  /* ============================ LISTA DE CITAS ========================== */
  function renderAppointments() {
    $('#pageSub').textContent = `${state.appointments.length} visitas en total`;
    const filters = ['todas', 'pendiente', 'confirmada', 'completada', 'cancelada'];

    $('#view').innerHTML = `
      <div class="toolbar">
        <div class="search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="searchInput" placeholder="Buscar por negocio, contacto, correo o dirección…" value="${UI.escape(state.search)}" />
        </div>
        <div class="spacer"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${filters.map((f) => `<button class="chip ${state.filter === f ? 'active' : ''}" onclick="App.setFilter('${f}')">${f === 'todas' ? 'Todas' : UI.STATUS_LABEL[f]}</button>`).join('')}
        </div>
      </div>
      <div id="apptTableWrap"></div>`;

    const input = $('#searchInput');
    input.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTable();
    });
    renderTable();
  }

  function filteredAppointments() {
    const q = state.search.trim().toLowerCase();
    return state.appointments.filter((a) => {
      if (state.filter !== 'todas' && a.status !== state.filter) return false;
      if (!q) return true;
      return [a.business_name, a.client_name, a.email, a.address, a.phone].some((f) =>
        (f || '').toLowerCase().includes(q)
      );
    });
  }

  function renderTable() {
    const rows = filteredAppointments();
    const wrap = $('#apptTableWrap');
    if (!rows.length) {
      wrap.innerHTML = `<div class="card">${emptyState('Sin resultados', 'Ajusta la búsqueda o agenda una nueva visita.')}</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Negocio</th><th>Contacto</th><th>Dirección</th><th>Fecha · Hora</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            ${rows
              .map(
                (a, i) => `
              <tr class="list-item-in" style="animation-delay:${i * 25}ms">
                <td>
                  <div style="display:flex;align-items:center;gap:10px">
                    <div class="avatar" style="width:32px;height:32px;font-size:12px">${UI.initials(label(a))}</div>
                    <div>
                      <div class="cell-name">${UI.escape(label(a))}</div>
                      ${a.contacted ? '<span class="cell-sub" style="color:var(--success)">● Contactado</span>' : '<span class="cell-sub" style="color:var(--warn)">● Por contactar</span>'}
                    </div>
                  </div>
                </td>
                <td>${contactLine(a) ? `<div style="font-size:13.5px;font-weight:550">${UI.escape(contactLine(a))}</div>` : ''}<div class="cell-sub">${UI.escape(a.phone) || '—'}</div><div class="cell-sub">${UI.escape(a.email) || ''}</div></td>
                <td><div class="cell-sub" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape(a.address) || '—'}</div></td>
                <td><div style="font-weight:600;font-size:13.5px">${UI.fmtDateShort(a.date)}</div><div class="cell-sub">${UI.fmtTime(a.time)}</div></td>
                <td>${UI.statusBadge(a.status)}</td>
                <td>
                  <div class="row-actions">
                    ${a.status !== 'completada' ? `<button class="mini-btn ok" title="Completar" onclick="App.complete(${a.id})"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>` : ''}
                    <button class="mini-btn" title="Editar" onclick="App.openForm(${a.id})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/></svg></button>
                    <button class="mini-btn del" title="Eliminar" onclick="App.remove(${a.id})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  /* ============================== CLIENTES ============================= */
  function renderClients() {
    $('#pageSub').textContent = META.clients.sub;
    const map = new Map();
    for (const a of state.appointments) {
      const key = (a.business_name || a.email || a.client_name).toLowerCase();
      if (!map.has(key))
        map.set(key, {
          name: label(a),
          contact: contactLine(a),
          phone: a.phone,
          email: a.email,
          count: 0,
          last: a.date,
          contacted: a.contacted,
        });
      const c = map.get(key);
      c.count++;
      if (a.date > c.last) c.last = a.date;
      if (a.phone) c.phone = a.phone;
    }
    const clients = [...map.values()].sort((a, b) => b.last.localeCompare(a.last));

    $('#view').innerHTML = `
      <div class="toolbar"><div class="section-title">${clients.length} negocios en tu cartera</div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px">
        ${clients
          .map(
            (c, i) => `
          <div class="card card-pad list-item-in" style="animation-delay:${i * 30}ms">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
              <div class="avatar" style="width:42px;height:42px;font-size:15px">${UI.initials(c.name)}</div>
              <div style="min-width:0">
                <div style="font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape(c.name)}</div>
                <div class="cell-sub">${c.contact ? `${UI.escape(c.contact)} · ` : ''}${c.count} visita${c.count === 1 ? '' : 's'}</div>
              </div>
            </div>
            <div class="cell-sub" style="display:flex;align-items:center;gap:7px;margin:4px 0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              ${UI.escape(c.phone) || 'Sin teléfono'}
            </div>
            <div class="cell-sub" style="display:flex;align-items:center;gap:7px">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.escape(c.email) || 'Sin correo'}</span>
            </div>
            <div class="divider"></div>
            <div class="cell-sub">Última visita: ${UI.fmtDateShort(c.last)}</div>
          </div>`
          )
          .join('')}
      </div>
      ${!clients.length ? emptyState('Aún no tienes clientes', 'Agenda tu primera visita para empezar tu cartera.') : ''}`;
  }

  /* ============================ RECORDATORIOS ========================== */
  function renderReminders() {
    $('#pageSub').textContent = META.reminders.sub;
    const items = reminderItems();
    $('#view').innerHTML = `
      <div class="card" style="margin-bottom:18px;border-left:3px solid var(--info)">
        <div class="card-pad" style="display:flex;gap:14px;align-items:flex-start">
          <div class="stat-ico" style="background:var(--info-bg);color:var(--info);margin:0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          </div>
          <div>
            <div class="section-title">Recordatorios automáticos por correo</div>
            <p class="muted" style="font-size:13.5px;margin-top:4px">El sistema envía avisos <b>24 h</b>, <b>2 h</b> y <b>30 min</b> antes de cada visita, y una alerta de <b>llamar al cliente</b> si aún no lo contactaste. ${state.settings.reminders_enabled === '1' ? '<span style="color:var(--success)">Activados.</span>' : '<span style="color:var(--warn)">Desactivados — actívalos en Configuración.</span>'}</p>
          </div>
        </div>
      </div>
      <div class="section-title" style="margin-bottom:12px">Requieren tu atención (${items.length})</div>
      ${
        items.length
          ? `<div class="card">${items.map((it, i) => reminderRow(it, i)).join('')}</div>`
          : `<div class="card">${emptyState('Todo bajo control', 'No hay acciones pendientes en las próximas horas.')}</div>`
      }`;
  }

  function reminderRow(it, i) {
    const a = it.a;
    const call = it.kind === 'call';
    return `
      <div class="agenda-row list-item-in" style="animation-delay:${i * 35}ms">
        <div class="stat-ico" style="width:38px;height:38px;margin:0;background:${call ? 'var(--warn-bg)' : 'var(--info-bg)'};color:${call ? 'var(--warn)' : 'var(--info)'}">
          ${
            call
              ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>'
              : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>'
          }
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600">${call ? '☎ Llamar a ' : 'Próxima: '}${UI.escape(label(a))}</div>
          <div class="cell-sub">${UI.fmtDate(a.date)} · ${UI.fmtTime(a.time)} — ${UI.relative(a.date, a.time)}</div>
        </div>
        ${call ? `<button class="btn btn-sm btn-soft" onclick="App.markContacted(${a.id},true)">Marcar contactado</button>` : ''}
        <button class="btn btn-sm btn-ghost" onclick="App.detail(${a.id})">Ver</button>
      </div>`;
  }

  /* ============================ CONFIGURACIÓN ========================== */
  function renderSettings() {
    $('#pageSub').textContent = META.settings.sub;
    const s = state.settings;
    $('#view').innerHTML = `
      <div style="max-width:680px;display:grid;gap:20px">
        <div class="card card-pad">
          <div class="section-title" style="margin-bottom:4px">Perfil y correo del negocio</div>
          <p class="muted" style="font-size:13px;margin-bottom:16px">Los avisos de <b>llamar al cliente</b>, los recordatorios y las nuevas visitas llegan al correo del negocio. El teléfono aparece en la confirmación que recibe el cliente.</p>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:14px">
            <div class="field"><label>Nombre del asesor</label><input class="input" id="s-advisor_name" value="${UI.escape(s.advisor_name || '')}" /></div>
            <div class="field"><label>Teléfono del asesor</label><input class="input" id="s-advisor_phone" value="${UI.escape(s.advisor_phone || '')}" placeholder="+57 300 000 0000" /></div>
            <div class="field" style="grid-column:1 / -1"><label>Correo del negocio (recibe los avisos)</label><input class="input" id="s-advisor_email" value="${UI.escape(s.advisor_email || '')}" placeholder="ventas@tuempresa.com" /></div>
          </div>
        </div>

        <div class="card card-pad">
          ${
            s.mail_provider === 'brevo'
              ? `<div class="section-title" style="margin-bottom:4px">Envío de correos</div>
                 <p class="muted" style="font-size:13px;margin-bottom:6px">Los correos salen por <b>Brevo</b>, configurado en el servidor. Las respuestas de los clientes llegan al correo del negocio.</p>`
              : `<div class="section-title" style="margin-bottom:4px">Correo (Gmail SMTP)</div>
          <p class="muted" style="font-size:13px;margin-bottom:16px">Usa una <b>contraseña de aplicación</b> de Google, no tu contraseña normal. <a href="https://myaccount.google.com/apppasswords" target="_blank" style="color:var(--accent)">Generar aquí ↗</a></p>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:14px">
            <div class="field"><label>Cuenta Gmail</label><input class="input" id="s-smtp_user" value="${UI.escape(s.smtp_user || '')}" placeholder="cuenta@gmail.com" /></div>
            <div class="field"><label>Contraseña de aplicación</label><input class="input" id="s-smtp_pass" type="password" value="${s.smtp_pass ? '********' : ''}" placeholder="16 caracteres" /></div>
          </div>`
          }
          <div style="display:flex;gap:18px;margin-top:16px;flex-wrap:wrap">
            <label style="display:flex;align-items:center;gap:9px;font-size:14px;color:var(--text-soft);cursor:pointer">
              <span class="switch"><input type="checkbox" id="s-notify_on_create" ${s.notify_on_create === '1' ? 'checked' : ''}/><span class="track"></span></span>
              Avisarme al agendar una visita
            </label>
            <label style="display:flex;align-items:center;gap:9px;font-size:14px;color:var(--text-soft);cursor:pointer">
              <span class="switch"><input type="checkbox" id="s-reminders_enabled" ${s.reminders_enabled === '1' ? 'checked' : ''}/><span class="track"></span></span>
              Activar recordatorios automáticos
            </label>
          </div>
          <div style="display:flex;gap:10px;margin-top:18px">
            <button class="btn btn-primary" onclick="App.saveSettings()">Guardar cambios</button>
            <button class="btn btn-ghost" onclick="App.testEmail()">Enviar correo de prueba</button>
          </div>
        </div>

        <div class="card card-pad">
          ${
            state.authEnabled
              ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px;padding-bottom:18px;border-bottom:1px solid var(--border)">
                  <div><div class="section-title">Sesión</div><p class="muted" style="font-size:13px">La app está protegida con contraseña.</p></div>
                  <button class="btn btn-ghost" onclick="App.logout()">Cerrar sesión</button>
                </div>`
              : ''
          }
          <div class="section-title" style="margin-bottom:4px">Respaldo y restauración</div>
          <p class="muted" style="font-size:13px;margin-bottom:16px">Exporta tus visitas a un archivo o restáuralas desde un respaldo.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn btn-ghost" onclick="App.exportBackup()">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Exportar respaldo
            </button>
            <button class="btn btn-ghost" onclick="document.getElementById('importFile').click()">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              Importar respaldo
            </button>
            <input type="file" id="importFile" accept="application/json" style="display:none" onchange="App.importBackup(event)" />
          </div>
        </div>
      </div>`;
  }

  /* ============================== ASISTENTE ============================ */
  const SUGGESTIONS = [
    '¿Qué visitas tengo mañana?',
    'Agenda a la Ferretería El Martillo el viernes a las 3 de la tarde',
    'Ya llamé a Carlos de la ferretería',
    'La visita de la panadería ya la hice',
  ];

  async function loadAgentStatus() {
    try {
      const s = await API.agentStatus();
      Object.assign(state.agent, {
        enabled: !!s.enabled,
        reachable: !!s.reachable,
        model: s.model || '',
      });
    } catch {
      state.agent.enabled = false;
    }
    $('#nav-agent').hidden = !state.agent.enabled;
  }

  function renderAgent() {
    const ag = state.agent;
    $('#pageSub').textContent = META.agent.sub;
    if (!ag.enabled) {
      $('#view').innerHTML =
        `<div class="card">${emptyState('Asistente desactivado', 'Actívalo en el servidor con AGENT_ENABLED=1 (ver README).')}</div>`;
      return;
    }
    $('#view').innerHTML = `
      <div class="card chat">
        <div class="chat-head">
          <span class="dot-status ${ag.reachable ? 'on' : 'off'}"></span>
          <span class="cell-sub">${ag.reachable ? 'Modelo listo' : 'El modelo no responde (¿está corriendo Ollama?)'} · ${UI.escape(ag.model)}</span>
        </div>
        <div class="chat-log" id="chatLog"></div>
        <form class="chat-input" id="chatForm">
          <input class="input" id="chatText" autocomplete="off" maxlength="2000"
            placeholder="Ej. Agenda a la Panadería La Espiga el lunes a las 10" />
          <button class="btn btn-primary" id="chatSend" type="submit">Enviar</button>
        </form>
      </div>`;
    renderChatLog();
    $('#chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      sendChat($('#chatText').value);
    });
    $('#chatText').focus();
  }

  function renderChatLog() {
    const log = $('#chatLog');
    if (!log) return;
    const ag = state.agent;
    const bubbles = ag.messages.map((m, i) => {
      const pending =
        m.pending && m.pending.state === 'open'
          ? `<div class="chat-actions">
              <button class="btn btn-sm btn-primary" onclick="App.agentDecide(${i}, true)">Confirmar</button>
              <button class="btn btn-sm btn-ghost" onclick="App.agentDecide(${i}, false)">Cancelar</button>
            </div>`
          : m.pending
            ? `<div class="cell-sub" style="margin-top:6px">${m.pending.state === 'done' ? '✅ Confirmado' : '✖ Cancelado'}</div>`
            : '';
      // Texto escapado; solo se permite **negrita** y saltos de línea del modelo
      const html = UI.escape(m.content)
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/\n/g, '<br>');
      return `<div class="bubble ${m.role}">${html}${pending}</div>`;
    });
    if (!ag.messages.length) {
      bubbles.push(`
        <div class="chat-empty">
          <p class="muted" style="margin-bottom:10px">Escribe qué necesitas. Los cambios siempre te piden confirmación.</p>
          ${SUGGESTIONS.map((s) => `<button class="chip" onclick="App.agentSuggest(this.textContent)">${UI.escape(s)}</button>`).join('')}
        </div>`);
    }
    if (ag.busy) bubbles.push('<div class="bubble assistant typing">Pensando…</div>');
    log.innerHTML = bubbles.join('');
    log.scrollTop = log.scrollHeight;
    const send = $('#chatSend');
    if (send) send.disabled = ag.busy;
  }

  async function sendChat(text) {
    const ag = state.agent;
    text = String(text || '').trim();
    if (!text || ag.busy) return;
    ag.messages.push({ role: 'user', content: text });
    ag.busy = true;
    const input = $('#chatText');
    if (input) input.value = '';
    renderChatLog();
    try {
      // Al modelo solo se le envía el texto de la conversación (sin estados de botones)
      const history = ag.messages.map((m) => ({ role: m.role, content: m.content }));
      const r = await API.agentChat(history);
      ag.messages.push({
        role: 'assistant',
        content: r.reply,
        pending: r.pending ? { id: r.pending.id, state: 'open' } : null,
      });
    } catch (e) {
      ag.messages.push({ role: 'assistant', content: `No pude responder: ${e.message}` });
    } finally {
      ag.busy = false;
      renderChatLog();
      $('#chatText')?.focus();
    }
  }

  async function agentDecide(index, accept) {
    const m = state.agent.messages[index];
    if (!m?.pending || m.pending.state !== 'open') return;
    try {
      const r = accept ? await API.agentConfirm(m.pending.id) : await API.agentCancel(m.pending.id);
      m.pending.state = accept ? 'done' : 'cancelled';
      state.agent.messages.push({ role: 'assistant', content: r.message });
      if (accept) {
        toast('success', 'Listo', r.message);
        await loadAll();
      }
    } catch (e) {
      m.pending.state = 'cancelled';
      toast('error', e.message);
    }
    renderChatLog();
  }

  /* ============================== ACCIONES ============================= */
  function openForm(id) {
    state.editingId = id || null;
    $('#formTitle').textContent = id ? 'Editar visita' : 'Nueva visita';
    $('#saveBtn').textContent = id ? 'Guardar cambios' : 'Guardar visita';
    const a = id ? state.appointments.find((x) => x.id == id) : null;
    $('#f-id').value = id || '';
    $('#f-business_name').value = a ? a.business_name || '' : '';
    $('#f-client_name').value = a ? a.client_name : '';
    $('#f-phone').value = a ? a.phone : '';
    $('#f-email').value = a ? a.email : '';
    $('#f-address').value = a ? a.address : '';
    $('#f-date').value = a ? a.date : today();
    $('#f-time').value = a ? a.time : '09:00';
    $('#f-status').value = a ? a.status : 'pendiente';
    $('#f-notes').value = a ? a.notes : '';
    $('#f-contacted').checked = a ? !!a.contacted : false;
    openModal('formOverlay');
    setTimeout(() => $('#f-business_name').focus(), 120);
  }

  async function save() {
    const data = {
      business_name: $('#f-business_name').value.trim(),
      client_name: $('#f-client_name').value.trim(),
      phone: $('#f-phone').value.trim(),
      email: $('#f-email').value.trim(),
      address: $('#f-address').value.trim(),
      date: $('#f-date').value,
      time: $('#f-time').value,
      status: $('#f-status').value,
      notes: $('#f-notes').value.trim(),
      contacted: $('#f-contacted').checked ? 1 : 0,
    };
    if ((!data.client_name && !data.business_name) || !data.date || !data.time) {
      toast(
        'warn',
        'Faltan datos',
        'Escribe el negocio o la persona de contacto, la fecha y la hora.'
      );
      return;
    }
    const btn = $('#saveBtn');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
      if (state.editingId) {
        await API.update(state.editingId, data);
        toast(
          'success',
          'Visita actualizada',
          `${data.business_name || data.client_name} fue guardada.`
        );
      } else {
        const r = await API.create(data);
        if (r.mail && r.mail.ok)
          toast('success', 'Visita agendada', 'Se envió la notificación por correo.');
        else if (r.mail && r.mail.message && r.mail.message !== 'demo' && !API.demoMode)
          toast(
            'success',
            'Visita agendada',
            'Guardada. (Correo no enviado: revisa Configuración.)'
          );
        else
          toast(
            'success',
            'Visita agendada',
            `${data.business_name || data.client_name} se agendó correctamente.`
          );
      }
      closeModal('formOverlay');
      await loadAll();
      render();
    } catch (e) {
      toast('error', e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = state.editingId ? 'Guardar cambios' : 'Guardar visita';
    }
  }

  function detail(id) {
    const a = state.appointments.find((x) => x.id == id);
    if (!a) return;
    $('#detailTitle').textContent = label(a);
    const row = (label, val, icon) => `
      <div style="display:flex;gap:11px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--border)">
        <div style="color:var(--text-faint);margin-top:2px">${icon}</div>
        <div><div class="cell-sub">${label}</div><div style="font-weight:550;font-size:14px;margin-top:1px">${UI.escape(val) || '—'}</div></div>
      </div>`;
    const ic = (p) =>
      `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    $('#detailBody').innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
        <div class="avatar" style="width:46px;height:46px;font-size:16px">${UI.initials(label(a))}</div>
        <div>${UI.statusBadge(a.status)} <span class="badge ${a.contacted ? 'b-completada' : 'b-pendiente'}" style="margin-left:4px">${a.contacted ? 'Contactado' : 'Por contactar'}</span></div>
      </div>
      ${row('Fecha y hora', `${UI.fmtDate(a.date)} · ${UI.fmtTime(a.time)}`, ic('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'))}
      ${a.business_name ? row('Persona de contacto', a.client_name, ic('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>')) : ''}
      ${row('Teléfono', a.phone, ic('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>'))}
      ${row('Correo', a.email, ic('<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/>'))}
      ${row('Dirección', a.address, ic('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'))}
      ${a.notes ? row('Notas', a.notes, ic('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>')) : ''}`;
    $('#detailFoot').innerHTML = `
      ${!a.contacted ? `<button class="btn btn-soft btn-sm" onclick="App.markContacted(${a.id},true);UI.closeModal('detailOverlay')">Marcar contactado</button>` : ''}
      ${a.status !== 'completada' ? `<button class="btn btn-soft btn-sm" onclick="App.complete(${a.id});UI.closeModal('detailOverlay')">Completar</button>` : ''}
      <button class="btn btn-ghost btn-sm" onclick="UI.closeModal('detailOverlay');App.openForm(${a.id})">Editar</button>`;
    openModal('detailOverlay');
  }

  async function complete(id) {
    try {
      await API.complete(id);
      toast('success', 'Visita realizada', 'Marcada como completada.');
      await loadAll();
      render();
    } catch (e) {
      toast('error', e.message);
    }
  }
  async function markContacted(id, val) {
    try {
      await API.setContacted(id, val);
      toast('success', 'Cliente contactado', 'Estado actualizado.');
      await loadAll();
      render();
    } catch (e) {
      toast('error', e.message);
    }
  }
  async function remove(id) {
    const a = state.appointments.find((x) => x.id == id);
    const ok = await confirm({
      title: '¿Eliminar visita?',
      message: `Se eliminará la visita a ${a ? label(a) : 'este cliente'}. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await API.remove(id);
      toast('success', 'Visita eliminada', 'Se quitó de tu agenda.');
      await loadAll();
      render();
    } catch (e) {
      toast('error', e.message);
    }
  }

  /* ----------------------------- Configuración --------------------------- */
  async function saveSettings() {
    const data = {
      advisor_name: $('#s-advisor_name').value.trim(),
      advisor_phone: $('#s-advisor_phone').value.trim(),
      advisor_email: $('#s-advisor_email').value.trim(),
      // Con Brevo no hay campos SMTP en pantalla: no se envían
      ...($('#s-smtp_user') && {
        smtp_user: $('#s-smtp_user').value.trim(),
        smtp_pass: $('#s-smtp_pass').value,
      }),
      notify_on_create: $('#s-notify_on_create').checked ? '1' : '0',
      reminders_enabled: $('#s-reminders_enabled').checked ? '1' : '0',
    };
    try {
      await API.saveSettings(data);
      state.settings = await API.getSettings();
      refreshChrome();
      toast('success', 'Configuración guardada', 'Tus cambios se aplicaron.');
    } catch (e) {
      toast('error', e.message);
    }
  }
  async function testEmail() {
    toast('info', 'Enviando', 'Probando tu configuración de correo…');
    try {
      const r = await API.testEmail();
      if (r.ok) toast('success', 'Correo enviado', 'Revisa tu bandeja de entrada.');
      else toast('error', 'No se pudo enviar', r.message || 'Revisa tus credenciales.');
    } catch (e) {
      toast('error', e.message);
    }
  }

  /* ------------------------------- Respaldo ------------------------------ */
  function exportBackup() {
    if (API.demoMode) {
      const payload = {
        app: 'inmocitas-crm',
        version: 1,
        exported_at: new Date().toISOString(),
        appointments: state.appointments,
      };
      downloadJSON(payload, `respaldo-visitas-${today()}.json`);
      toast('success', 'Respaldo exportado', 'Archivo descargado.');
      return;
    }
    window.location.href = API.exportUrl();
    toast('success', 'Respaldo exportado', 'Archivo descargado.');
  }
  function downloadJSON(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function importBackup(ev) {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const list = Array.isArray(data) ? data : data.appointments;
      if (!Array.isArray(list)) throw new Error('Formato no reconocido.');
      const replace = await confirm({
        title: 'Importar respaldo',
        message: `Se encontraron ${list.length} visitas. ¿Reemplazar las actuales? (Cancelar = agregar a las existentes)`,
        okText: 'Reemplazar',
      });
      const r = await API.importBackup({
        appointments: list,
        mode: replace ? 'replace' : 'append',
      });
      toast('success', 'Respaldo importado', `${r.imported ?? list.length} visitas restauradas.`);
      if (r.skipped)
        toast(
          'warn',
          `${r.skipped} visita(s) omitida(s)`,
          r.invalid && r.invalid[0]
            ? `Fila ${r.invalid[0].row}: ${r.invalid[0].error}`
            : 'Tenían datos inválidos.'
        );
      await loadAll();
      go('appointments');
    } catch (e) {
      toast('error', 'No se pudo importar', e.message);
    }
    ev.target.value = '';
  }

  /* ------------------------------ Calendario nav ------------------------- */
  function setCalMode(m) {
    state.calMode = m;
    renderCalendar();
  }
  function calToday() {
    state.calCursor = new Date();
    renderCalendar();
  }
  function calNav(dir) {
    const c = state.calCursor;
    if (state.calMode === 'mes') c.setMonth(c.getMonth() + dir);
    else if (state.calMode === 'semana') c.setDate(c.getDate() + dir * 7);
    else c.setDate(c.getDate() + dir);
    state.calCursor = new Date(c);
    renderCalendar();
  }
  function setFilter(f) {
    state.filter = f;
    renderAppointments();
  }

  /* ------------------------------ Sidebar móvil -------------------------- */
  function openSidebar() {
    $('#sidebar').classList.add('open');
    $('#scrim').classList.add('open');
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#scrim').classList.remove('open');
  }

  /* ------------------------------- Helpers UI ---------------------------- */
  function emptyState(title, msg) {
    return `<div class="empty">
      <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      <div style="font-weight:650;color:var(--text-soft)">${title}</div>
      <div style="font-size:13.5px;margin-top:4px">${msg}</div>
    </div>`;
  }

  /* ================================ INIT =============================== */
  function init() {
    UI.initTheme();
    UI.initModals();
    $$('.nav-item').forEach((n) => n.addEventListener('click', () => go(n.dataset.view)));
    $('#newBtnTop').addEventListener('click', () => openForm());
    $('#saveBtn').addEventListener('click', save);
    $('#menuBtn').addEventListener('click', openSidebar);
    $('#scrim').addEventListener('click', closeSidebar);
    $('#apptForm').addEventListener('submit', (e) => {
      e.preventDefault();
      save();
    });

    loadAll().then(render);
    loadAgentStatus();
    API.authMe()
      .then((me) => {
        state.authEnabled = !!me.authEnabled;
      })
      .catch(() => {});
    // Refresco suave de "relativo" cada minuto
    setInterval(() => {
      if (state.view === 'dashboard' || state.view === 'reminders') render();
    }, 60000);
  }

  // API pública para los onclick inline
  window.App = {
    go,
    openForm,
    save,
    detail,
    complete,
    markContacted,
    remove,
    saveSettings,
    testEmail,
    exportBackup,
    importBackup,
    setCalMode,
    calToday,
    calNav,
    setFilter,
    agentDecide,
    agentSuggest: (text) => sendChat(text),
    logout: async () => {
      try {
        await API.logout();
      } finally {
        location.replace('/login.html');
      }
    },
  };

  document.addEventListener('DOMContentLoaded', init);
})();
