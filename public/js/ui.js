/* ===========================================================================
   ui.js — Toasts, modales, tema y utilidades de formato reutilizables.
   =========================================================================== */
const UI = (() => {
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

  /* --------------------------------- Tema -------------------------------- */
  function applyTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.classList.toggle('dark', dark);
    $('#iconMoon').style.display = dark ? 'none' : 'block';
    $('#iconSun').style.display = dark ? 'block' : 'none';
    try {
      localStorage.setItem('inmocitas-theme', theme);
    } catch (e) {
      /* almacenamiento no disponible */
    }
  }
  function initTheme() {
    let saved;
    try {
      saved = localStorage.getItem('inmocitas-theme');
    } catch (e) {
      /* almacenamiento no disponible */
    }
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));
    $('#themeBtn').addEventListener('click', () => {
      const isDark = document.documentElement.classList.contains('dark');
      applyTheme(isDark ? 'light' : 'dark');
    });
  }

  /* -------------------------------- Toasts ------------------------------- */
  const icons = {
    success: '<path d="M20 6L9 17l-5-5"/>',
    error: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    info: '<line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/><circle cx="12" cy="12" r="10"/>',
    warn: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  };
  const titles = {
    success: 'Listo',
    error: 'Algo salió mal',
    info: 'Información',
    warn: 'Atención',
  };

  function toast(type, title, msg) {
    if (typeof msg === 'undefined') {
      msg = title;
      title = titles[type] || '';
    }
    const el = document.createElement('div');
    el.className = `toast t-${type}`;
    el.innerHTML = `
      <div class="toast-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${icons[type] || icons.info}</svg></div>
      <div style="flex:1"><div class="toast-title">${title}</div>${msg ? `<div class="toast-msg">${msg}</div>` : ''}</div>`;
    $('#toasts').appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  /* -------------------------------- Modales ------------------------------ */
  function openModal(id) {
    $('#' + id).classList.add('open');
  }
  function closeModal(id) {
    $('#' + id).classList.remove('open');
  }
  function closeAll() {
    $$('.overlay').forEach((o) => o.classList.remove('open'));
  }

  function initModals() {
    $$('.overlay').forEach((ov) => {
      ov.addEventListener('click', (e) => {
        if (e.target === ov) ov.classList.remove('open');
      });
      $$('[data-close]', ov).forEach((b) =>
        b.addEventListener('click', () => ov.classList.remove('open'))
      );
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAll();
    });
  }

  /* Confirmación reutilizable (promesa) */
  function confirm({ title, message, okText = 'Eliminar' }) {
    return new Promise((resolve) => {
      $('#confirmTitle').textContent = title || '¿Confirmar?';
      $('#confirmMsg').textContent = message || '';
      const okBtn = $('#confirmOk');
      okBtn.textContent = okText;
      openModal('confirmOverlay');
      const cleanup = () => {
        okBtn.onclick = null;
        $$('[data-close]', $('#confirmOverlay')).forEach((b) => (b.onclick = null));
      };
      okBtn.onclick = () => {
        cleanup();
        closeModal('confirmOverlay');
        resolve(true);
      };
      $$('#confirmOverlay [data-close]').forEach(
        (b) =>
          (b.onclick = () => {
            cleanup();
            resolve(false);
          })
      );
    });
  }

  /* ------------------------------- Formato ------------------------------- */
  const DOW = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const MON = [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ];

  function parseDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtDate(dateStr) {
    const d = parseDate(dateStr);
    return `${DOW[d.getDay()]}, ${d.getDate()} de ${MON[d.getMonth()]}`;
  }
  function fmtDateShort(dateStr) {
    const d = parseDate(dateStr);
    return `${d.getDate()} ${MON[d.getMonth()].slice(0, 3)}`;
  }
  function fmtTime(t) {
    const [h, m] = t.split(':').map(Number);
    const ampm = h >= 12 ? 'p.m.' : 'a.m.';
    const h12 = h % 12 || 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }
  function relative(dateStr, timeStr) {
    const target = new Date(`${dateStr}T${timeStr}:00`);
    const diff = target - new Date();
    const mins = Math.round(diff / 60000);
    if (mins < -1440) return 'Hace días';
    if (mins < 0) return 'Pasó';
    if (mins < 60) return `En ${mins} min`;
    if (mins < 1440) return `En ${Math.round(mins / 60)} h`;
    const days = Math.round(mins / 1440);
    return days === 1 ? 'Mañana' : `En ${days} días`;
  }
  function initials(name) {
    return name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('');
  }
  const STATUS_LABEL = {
    pendiente: 'Pendiente',
    confirmada: 'Confirmada',
    completada: 'Completada',
    cancelada: 'Cancelada',
  };
  function statusBadge(s) {
    return `<span class="badge b-${s}"><span class="dot"></span>${STATUS_LABEL[s] || s}</span>`;
  }
  function escape(str = '') {
    return String(str).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  }

  return {
    $,
    $$,
    initTheme,
    toast,
    openModal,
    closeModal,
    closeAll,
    initModals,
    confirm,
    fmtDate,
    fmtDateShort,
    fmtTime,
    relative,
    initials,
    statusBadge,
    parseDate,
    todayStr,
    escape,
    DOW,
    MON,
    STATUS_LABEL,
  };
})();
