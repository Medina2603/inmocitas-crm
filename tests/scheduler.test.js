/**
 * scheduler.tick() con reloj simulado.
 *
 * - El reloj de JS (Date) se simula con mock.timers.
 * - El filtro SQL del scheduler usa la fecha real de SQLite (date('now')), por
 *   eso las citas se crean unos días en el FUTURO real y el reloj simulado se
 *   ubica justo antes de cada ventana de aviso.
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

const row = (id) => h.db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
const labels = () => sendReminder.mock.calls.map((c) => c.arguments[1]);

before(() => {
  h.setSetting('notify_on_create', '0');
  h.setSetting('reminders_enabled', '1');
  // Credenciales falsas: el scheduler solo exige que existan. El envío está simulado.
  h.setSetting('smtp_user', 'demo@example.com');
  h.setSetting('smtp_pass', 'clave-falsa');
});
after(() => h.cleanup());

beforeEach(() => {
  h.clearAppointments();
  sendReminder = mock.method(mailer, 'sendReminder', async () => ({ ok: true }));
  sendCallAlert = mock.method(mailer, 'sendCallAlert', async () => ({ ok: true }));
  h.setSetting('reminders_enabled', '1');
});
afterEach(() => mock.restoreAll());

describe('ventanas de recordatorio', () => {
  for (const [minutes, label, col] of [
    [24 * 60, '24 horas', 'reminder_24'],
    [2 * 60, '2 horas', 'reminder_2'],
    [30, '30 minutos', 'reminder_30'],
  ]) {
    test(`envía el aviso de ${label} una sola vez`, async () => {
      const a = h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
      await tickAt(minutes - 2);
      assert.deepEqual(labels(), [label]);
      assert.equal(row(a.id)[col], 1);

      await tickAt(minutes - 3); // siguiente minuto: misma ventana
      assert.equal(sendReminder.mock.callCount(), 1, 'no debe repetirse');
    });
  }

  test('fuera de las ventanas no envía nada', async () => {
    h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    for (const m of [24 * 60 + 5, 23 * 60, 3 * 60, 60, 10]) await tickAt(m);
    assert.equal(sendReminder.mock.callCount(), 0);
  });

  test('ignora citas completadas o canceladas', async () => {
    h.insertAppointment({ date: DATE, time: TIME, status: 'completada', contacted: 1 });
    h.insertAppointment({ date: DATE, time: TIME, status: 'cancelada', contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 0);
  });

  test('no envía si los recordatorios están desactivados', async () => {
    h.setSetting('reminders_enabled', '0');
    h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 0);
  });
});

describe('alerta de llamar al cliente', () => {
  test('se envía una vez si el cliente no fue contactado', async () => {
    const a = h.insertAppointment({ date: DATE, time: TIME, contacted: 0 });
    await tickAt(26 * 60 - 1);
    await tickAt(25 * 60);
    assert.equal(sendCallAlert.mock.callCount(), 1);
    assert.equal(row(a.id).call_alert, 1);
  });

  test('no se envía si el cliente ya fue contactado', async () => {
    h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(26 * 60 - 1);
    assert.equal(sendCallAlert.mock.callCount(), 0);
  });
});

describe('reprogramar vuelve a habilitar los avisos', () => {
  test('tras cambiar la hora por PUT, el aviso de 24 h se envía de nuevo', async () => {
    const a = h.insertAppointment({ date: DATE, time: TIME, contacted: 1 });
    await tickAt(24 * 60 - 2);
    assert.equal(sendReminder.mock.callCount(), 1);

    // Se mueve la cita una hora más tarde
    await request(app).put(`/api/appointments/${a.id}`).send({ time: '13:00' }).expect(200);
    assert.equal(row(a.id).reminder_24, 0);

    await tickAt(24 * 60 - 2 - 60); // 24 h antes de la nueva hora
    assert.deepEqual(labels(), ['24 horas', '24 horas']);
  });
});
