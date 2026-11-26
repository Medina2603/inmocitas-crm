/**
 * scheduler.tick() con reloj simulado.
 *
 * - El reloj de JS (Date) se simula con mock.timers.
 * - El scheduler calcula el rango de fechas con el reloj de JS, así que las
 *   citas pueden estar en cualquier fecha; se usan unos días en el futuro.
 * - El mailer se reemplaza con mocks: ningún test envía correos.
 */
const h = require('./helpers'); // primero: base temporal
const { test, describe, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mailer = require('../src/mailer');
const scheduler = require('../src/scheduler');
const app = require('../src/app');

const pad = (n) => String(n).padStart(2, '0');
const MIN = 60 * 1000;

/** Fecha local real dentro de `days` días, como YYYY-MM-DD. */
function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DATE = futureDate(3);
const TIME = '12:00';
const TARGET = new Date(`${DATE}T${TIME}:00`).getTime();

let sendReminder;
let sendCallAlert;

/** Ejecuta tick() con el reloj en `minutesBefore` minutos antes de la cita. */
async function tickAt(minutesBefore) {
  mock.timers.enable({ apis: ['Date'], now: TARGET - minutesBefore * MIN });
  try {
    await scheduler.tick();
  } finally {
    mock.timers.reset();
  }
}

const row = (id) => h.get('SELECT * FROM appointments WHERE id = ?', [id]);
const labels = () => sendReminder.mock.calls.map((c) => c.arguments[1]);

before(async () => {
  await h.setSetting('notify_on_create', '0');
  await h.setSetting('reminders_enabled', '1');
  // Credenciales falsas: el scheduler solo exige que existan. El envío está simulado.
  await h.setSetting('smtp_user', 'demo@example.com');
  await h.setSetting('smtp_pass', 'clave-falsa');
});
after(() => h.cleanup());

beforeEach(async () => {
  await h.clearAppointments();
  sendReminder = mock.method(mailer, 'sendReminder', async () => ({ ok: true }));
  sendCallAlert = mock.method(mailer, 'sendCallAlert', async () => ({ ok: true }));
  await h.setSetting('reminders_enabled', '1');
});
afterEach(() => mock.restoreAll());

describe('ventanas de recordatorio', () => {
  for (const [minutes, label, col] of [
    [24 * 60, '24 horas', 'reminder_24'],
    [2 * 60, '2 horas', 'reminder_2'],
    [30, '30 minutos', 'reminder_30'],
  ]) {
    test(`envía el aviso de ${label} una sola vez`, async () => {
      const a = await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
      await tickAt(minutes - 2);
      assert.deepEqual(labels(), [label]);
      assert.equal((await row(a.id))[col], 1);

      await tickAt(minutes - 3); // siguiente minuto: misma ventana
      assert.equal(sendReminder.mock.callCount(), 1, 'no debe repetirse');
    });
  }

  test('fuera de las ventanas no envía nada', async () => {
    await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    for (const m of [24 * 60 + 5, 23 * 60, 3 * 60, 60, 10]) await tickAt(m);
    assert.equal(sendReminder.mock.callCount(), 0);
  });

  test('ignora citas completadas o canceladas', async () => {
    await h.insertAppointment({ date: DATE, time: TIME, status: 'completada', contacted: 1 });
    await h.insertAppointment({ date: DATE, time: TIME, status: 'cancelada', contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 0);
  });

  test('no envía si los recordatorios están desactivados', async () => {
    await h.setSetting('reminders_enabled', '0');
    await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 0);
  });
});

describe('alerta de llamar al cliente', () => {
  test('se envía una vez si el cliente no fue contactado', async () => {
    const a = await h.insertAppointment({ date: DATE, time: TIME, contacted: 0 });
    await tickAt(26 * 60 - 1);
    await tickAt(25 * 60);
    assert.equal(sendCallAlert.mock.callCount(), 1);
    assert.equal((await row(a.id)).call_alert, 1);
  });

  test('no se envía si el cliente ya fue contactado', async () => {
    await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(26 * 60 - 1);
    assert.equal(sendCallAlert.mock.callCount(), 0);
  });
});

describe('reprogramar vuelve a habilitar los avisos', () => {
  test('tras cambiar la hora por PUT, el aviso de 24 h se envía de nuevo', async () => {
    const a = await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 1);

    // Se mueve la cita una hora más tarde
    await request(app).put(`/api/appointments/${a.id}`).send({ time: '13:00' }).expect(200);
    assert.equal((await row(a.id)).reminder_24, 0);

    await tickAt(24 * 60 - 2 - 60); // 24 h antes de la nueva hora
    assert.deepEqual(labels(), ['24 horas', '24 horas']);
  });
});

describe('ahorro de consultas (Neon gratis)', () => {
  test('con la copia en memoria, las revisiones no consultan la base', async () => {
    await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(10 * 60); // carga la copia
    const all = mock.method(h.db, 'all');
    for (let m = 10 * 60 - 1; m > 10 * 60 - 30; m--) await tickAt(m); // 29 revisiones
    assert.equal(all.mock.callCount(), 0);
  });

  test('un cambio en una visita recarga la copia en la siguiente revisión', async () => {
    const a = await h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(10 * 60);
    await request(app).put(`/api/appointments/${a.id}`).send({ notes: 'x' }).expect(200);
    const all = mock.method(h.db, 'all');
    await tickAt(10 * 60 - 1);
    assert.equal(all.mock.callCount(), 1);
  });
});

describe('GET /api/cron/tick', () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
  });
  test('sin CRON_SECRET no existe', async () => {
    await request(app).get('/api/cron/tick').expect(404);
  });
  test('exige la clave y ejecuta la revisión', async () => {
    process.env.CRON_SECRET = 'clave-cron';
    await request(app).get('/api/cron/tick?key=mala').expect(401);
    const r = await request(app).get('/api/cron/tick').set('X-Cron-Key', 'clave-cron').expect(200);
    assert.equal(r.body.ok, true);
    assert.ok(r.body.lastTick);
  });
  test('no pide sesión aunque haya AUTH_PASSWORD', async () => {
    process.env.CRON_SECRET = 'clave-cron';
    process.env.AUTH_PASSWORD = 'x';
    try {
      await request(app).get('/api/cron/tick?key=clave-cron').expect(200);
      await request(app).get('/api/appointments').expect(401);
    } finally {
      delete process.env.AUTH_PASSWORD;
    }
  });
});
