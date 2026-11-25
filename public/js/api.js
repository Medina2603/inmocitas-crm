/* ===========================================================================
   api.js — Cliente REST hacia el backend Express.
   Si el backend no está disponible (p. ej. al abrir el HTML directamente),
   cae automáticamente a un modo DEMO en memoria con datos simulados, para que
   la interfaz siga siendo completamente navegable.
   =========================================================================== */
const API = (() => {
  const base = '/api';
  let demoMode = false;

  /* ---------------------------- Datos simulados -------------------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const dStr = (off) => {
    const d = new Date();
    d.setDate(d.getDate() + off);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  let demoData = [
    {
      id: 1,
      client_name: 'María Fernanda Gómez',
      business_name: 'Panadería La Espiga',
      phone: '+57 310 555 0182',
      email: 'maria.gomez@example.com',
      address: 'Cra. 7 #71-21, Local 2, Bogotá',
      date: dStr(0),
      time: '10:30',
      notes: 'Usa caja registradora manual. Interesada en inventario y facturación electrónica.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      id: 2,
      client_name: 'Carlos Ramírez',
      business_name: 'Ferretería El Tornillo',
      phone: '+57 320 555 7741',
      email: 'carlos.ramirez@example.com',
      address: 'Calle 100 #11-60, Local 5, Bogotá',
      date: dStr(0),
      time: '15:00',
      notes: 'Primera visita. Llevar demo del módulo de inventario.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      id: 3,
      client_name: 'Laura Jiménez',
      business_name: 'Restaurante Sazón Criollo',
      phone: '+57 315 555 2290',
      email: 'laura.jimenez@example.com',
      address: 'Av. 19 #120-71, Bogotá',
      date: dStr(1),
      time: '09:00',
      notes: 'Segunda visita: quiere ver comandas en tablet y cierre de caja.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      id: 4,
      client_name: 'Andrés Torres',
      business_name: 'Droguería Salud Total',
      phone: '+57 301 555 8810',
      email: 'andres.torres@example.com',
      address: 'Cra. 15 #93-75, Bogotá',
      date: dStr(2),
      time: '11:00',
      notes: 'Tiene 3 sedes. Preguntar por licencias multi-sucursal.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      id: 5,
      client_name: 'Diana Castaño',
      business_name: 'Boutique Aurora',
      phone: '+57 312 555 4455',
      email: 'diana.castano@example.com',
      address: 'Calle 26 #68-35, Local 14, Bogotá',
      date: dStr(4),
      time: '16:30',
      notes: 'Esperando aprobación del socio para la propuesta.',
      status: 'pendiente',
      contacted: 1,
    },
    {
      id: 6,
      client_name: 'Julián Mejía',
      business_name: 'Papelería Mundo Escolar',
      phone: '+57 318 555 9032',
      email: 'julian.mejia@example.com',
      address: 'Cra. 11 #82-01, Bogotá',
      date: dStr(-2),
      time: '14:00',
      notes: 'Cierre exitoso. Firmó plan anual.',
      status: 'completada',
      contacted: 1,
    },
    {
      id: 7,
      client_name: 'Paola Rincón',
      business_name: 'Minimercado Don Pepe',
      phone: '+57 304 555 1188',
      email: 'paola.rincon@example.com',
      address: 'Calle 53 #25-40, Bogotá',
      date: dStr(-5),
      time: '10:00',
      notes: 'El local estaba cerrado. Reagendar.',
      status: 'cancelada',
      contacted: 1,
    },
  ];
  let demoSettings = {
    advisor_name: 'Asesor Demo',
    advisor_phone: '',
    advisor_email: '',
    smtp_user: '',
    smtp_pass: '',
    notify_on_create: '1',
    reminders_enabled: '1',
  };
  let demoSeq = 100;

  async function req(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && !url.startsWith('/auth/')) {
      // Sesión vencida o sin iniciar: al formulario de ingreso
      location.replace('/login.html');
      throw new Error('Inicia sesión para continuar.');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Error ${res.status}`);
    }
    return res.status === 204 ? null : res.json();
  }

  /* Detecta si hay backend; si falla la primera llamada, activa modo DEMO */
  async function safe(method, url, body, demoFn) {
    if (demoMode) return demoFn();
    try {
      return await req(method, url, body);
    } catch (e) {
      // Solo caemos a demo si es error de red (backend ausente)
      if (e instanceof TypeError) {
        demoMode = true;
        UI &&
          UI.toast &&
          UI.toast('info', 'Modo demostración', 'Sin backend: mostrando datos simulados.');
        return demoFn();
      }
      throw e;
    }
  }

  return {
    get demoMode() {
      return demoMode;
    },

    list: () =>
      safe('GET', '/appointments', null, () =>
        [...demoData].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
      ),

    create: (data) =>
      safe('POST', '/appointments', data, () => {
        const a = { id: ++demoSeq, contacted: 0, ...data };
        demoData.push(a);
        return { appointment: a, mail: { ok: false, message: 'demo' } };
      }),

    update: (id, data) =>
      safe('PUT', '/appointments/' + id, data, () => {
        const i = demoData.findIndex((x) => x.id == id);
        demoData[i] = { ...demoData[i], ...data };
        return demoData[i];
      }),

    complete: (id) =>
      safe('PATCH', '/appointments/' + id + '/complete', null, () => {
        const a = demoData.find((x) => x.id == id);
        a.status = 'completada';
        return a;
      }),

    setContacted: (id, contacted) =>
      safe('PATCH', '/appointments/' + id + '/contacted', { contacted }, () => {
        const a = demoData.find((x) => x.id == id);
        a.contacted = contacted ? 1 : 0;
        return a;
      }),

    remove: (id) =>
      safe('DELETE', '/appointments/' + id, null, () => {
        demoData = demoData.filter((x) => x.id != id);
        return { ok: true };
      }),

    getSettings: () =>
      safe('GET', '/settings', null, () => ({
        ...demoSettings,
        smtp_pass: demoSettings.smtp_pass ? '********' : '',
      })),

    saveSettings: (data) =>
      safe('PUT', '/settings', data, () => {
        Object.assign(demoSettings, data);
        return { ok: true };
      }),

    testEmail: () =>
      safe('POST', '/settings/test', null, () => ({
        ok: false,
        message: 'No disponible en modo demo.',
      })),

    exportUrl: () => base + '/backup/export',

    authMe: () => safe('GET', '/auth/me', null, () => ({ authEnabled: false, loggedIn: true })),
    logout: () => req('POST', '/auth/logout'),

    // Asistente de IA: sin datos simulados; en modo demo queda desactivado.
    agentStatus: () =>
      safe('GET', '/agent/status', null, () => ({ enabled: false, reachable: false })),
    agentChat: (messages) => req('POST', '/agent/chat', { messages }),
    agentConfirm: (id) => req('POST', `/agent/actions/${encodeURIComponent(id)}/confirm`),
    agentCancel: (id) => req('POST', `/agent/actions/${encodeURIComponent(id)}/cancel`),

    importBackup: (payload) =>
      safe('POST', '/backup/import', payload, () => {
        if (payload.mode === 'replace') demoData = [];
        payload.appointments.forEach((a) => demoData.push({ id: ++demoSeq, ...a }));
        return { ok: true, imported: payload.appointments.length };
      }),
  };
})();
