const h = require('./helpers'); // primero: base temporal
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');

const NEW = { client_name: 'Laura Prueba', date: '2030-03-10', time: '15:00' };

before(() => h.setSetting('notify_on_create', '0')); // sin correos en los tests
after(() => h.cleanup());
beforeEach(() => h.clearAppointments());

describe('GET /api/health', () => {
  test('responde ok', async () => {
    const res = await request(app).get('/api/health').expect(200);
    assert.equal(res.body.ok, true);
  });
});

describe('CRUD de citas', () => {
  test('crea, lista, consulta, edita y elimina', async () => {
    const created = await request(app).post('/api/appointments').send(NEW).expect(201);
    const a = created.body.appointment;
    assert.equal(a.client_name, 'Laura Prueba');
    assert.equal(a.status, 'pendiente');
    assert.equal(a.contacted, 0);

    const list = await request(app).get('/api/appointments').expect(200);
    assert.equal(list.body.length, 1);

    await request(app).get(`/api/appointments/${a.id}`).expect(200);

    const edited = await request(app)
      .put(`/api/appointments/${a.id}`)
      .send({ notes: 'Trae documentos', status: 'confirmada' })
      .expect(200);
    assert.equal(edited.body.notes, 'Trae documentos');
    assert.equal(edited.body.status, 'confirmada');
    assert.equal(edited.body.time, '15:00'); // lo no enviado se conserva

    await request(app).delete(`/api/appointments/${a.id}`).expect(200);
    await request(app).get(`/api/appointments/${a.id}`).expect(404);
  });

  test('lista ordenada por fecha y hora', async () => {
    await h.insertAppointment({ client_name: 'C', date: '2030-01-02', time: '09:00' });
    await h.insertAppointment({ client_name: 'A', date: '2030-01-01', time: '18:00' });
    await h.insertAppointment({ client_name: 'B', date: '2030-01-02', time: '08:00' });
    const res = await request(app).get('/api/appointments').expect(200);
    assert.deepEqual(
      res.body.map((a) => a.client_name),
      ['A', 'B', 'C']
    );
  });

  test('normaliza la hora H:MM al crear', async () => {
    const res = await request(app)
      .post('/api/appointments')
      .send({ ...NEW, time: '9:05' })
      .expect(201);
    assert.equal(res.body.appointment.time, '09:05');
  });

  test('PATCH complete y contacted', async () => {
    const a = await h.insertAppointment({});
    const c = await request(app).patch(`/api/appointments/${a.id}/complete`).expect(200);
    assert.equal(c.body.status, 'completada');
    const k = await request(app)
      .patch(`/api/appointments/${a.id}/contacted`)
      .send({ contacted: true })
      .expect(200);
    assert.equal(k.body.contacted, 1);
  });

  test('404 en citas que no existen', async () => {
    await request(app).put('/api/appointments/9999').send({}).expect(404);
    await request(app).delete('/api/appointments/9999').expect(404);
    await request(app).patch('/api/appointments/9999/complete').expect(404);
  });
});

describe('Validación en la API', () => {
  test('POST inválido → 400 con error y detalle por campo', async () => {
    const res = await request(app)
      .post('/api/appointments')
      .send({ client_name: '', date: '2026-02-31', time: '25:00', email: 'x@' })
      .expect(400);
    assert.equal(typeof res.body.error, 'string');
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['client_name', 'date', 'email', 'time']);
    const list = await request(app).get('/api/appointments');
    assert.equal(list.body.length, 0); // no se guardó nada
  });

  test('PUT inválido → 400 y la cita no cambia', async () => {
    const a = await h.insertAppointment({ time: '10:00' });
    await request(app).put(`/api/appointments/${a.id}`).send({ time: '10:00 am' }).expect(400);
    await request(app).put(`/api/appointments/${a.id}`).send({ status: 'borrada' }).expect(400);
    await request(app).put(`/api/appointments/${a.id}`).send({ client_name: '   ' }).expect(400);
    const after = await request(app).get(`/api/appointments/${a.id}`);
    assert.equal(after.body.time, '10:00');
    assert.equal(after.body.status, 'pendiente');
  });

  test('JSON malformado → 400 en JSON', async () => {
    const res = await request(app)
      .post('/api/appointments')
      .set('Content-Type', 'application/json')
      .send('{"client_name":')
      .expect(400);
    assert.match(res.body.error, /JSON/);
  });
});

describe('Reprogramar reinicia los avisos (bug §2.1)', () => {
  const sent = { reminder_24: 1, reminder_2: 1, reminder_30: 1, call_alert: 1 };
  const flags = (r) => ({
    reminder_24: r.reminder_24,
    reminder_2: r.reminder_2,
    reminder_30: r.reminder_30,
    call_alert: r.call_alert,
  });
  const markSent = (id) =>
    h.run(
      'UPDATE appointments SET reminder_24=1, reminder_2=1, reminder_30=1, call_alert=1 WHERE id=?',
      [id]
    );

  test('cambiar la hora pone las banderas en 0', async () => {
    const a = await h.insertAppointment({});
    await markSent(a.id);
    const res = await request(app)
      .put(`/api/appointments/${a.id}`)
      .send({ time: '17:45' })
      .expect(200);
    assert.deepEqual(flags(res.body), {
      reminder_24: 0,
      reminder_2: 0,
      reminder_30: 0,
      call_alert: 0,
    });
  });

  test('cambiar la fecha pone las banderas en 0', async () => {
    const a = await h.insertAppointment({});
    await markSent(a.id);
    const res = await request(app)
      .put(`/api/appointments/${a.id}`)
      .send({ date: '2030-02-01' })
      .expect(200);
    assert.deepEqual(flags(res.body), {
      reminder_24: 0,
      reminder_2: 0,
      reminder_30: 0,
      call_alert: 0,
    });
  });

  test('editar otros campos o reenviar la misma fecha/hora las conserva', async () => {
    const a = await h.insertAppointment({});
    await markSent(a.id);
    let res = await request(app).put(`/api/appointments/${a.id}`).send({ notes: 'x' }).expect(200);
    assert.deepEqual(flags(res.body), sent);
    res = await request(app)
      .put(`/api/appointments/${a.id}`)
      .send({ date: a.date, time: a.time, client_name: a.client_name })
      .expect(200);
    assert.deepEqual(flags(res.body), sent);
  });
});

describe('Respaldo', () => {
  test('exportar y reimportar (reemplazar) conserva las citas', async () => {
    await h.insertAppointment({ client_name: 'Uno' });
    await h.insertAppointment({ client_name: 'Dos', status: 'confirmada', contacted: 1 });
    const exp = await request(app).get('/api/backup/export').expect(200);
    const appointments = JSON.parse(exp.text).appointments;
    const imp = await request(app)
      .post('/api/backup/import')
      .send({ mode: 'replace', appointments })
      .expect(200);
    assert.equal(imp.body.imported, 2);
    const list = await request(app).get('/api/appointments');
    assert.deepEqual(list.body.map((a) => a.client_name).sort(), ['Dos', 'Uno']);
  });

  test('agregar omite las citas inválidas e informa cuáles', async () => {
    const res = await request(app)
      .post('/api/backup/import')
      .send({
        mode: 'append',
        appointments: [
          { client_name: 'Válida', date: '2030-01-01', time: '08:00' },
          { client_name: 'Mala', date: '2030-99-01', time: '08:00' },
        ],
      })
      .expect(200);
    assert.equal(res.body.imported, 1);
    assert.equal(res.body.skipped, 1);
    assert.equal(res.body.invalid[0].row, 2);
  });

  test('reemplazar con una cita inválida no borra nada', async () => {
    await h.insertAppointment({ client_name: 'Existente' });
    await request(app)
      .post('/api/backup/import')
      .send({
        mode: 'replace',
        appointments: [{ client_name: '', date: '2030-01-01', time: '08:00' }],
      })
      .expect(400);
    const list = await request(app).get('/api/appointments');
    assert.deepEqual(
      list.body.map((a) => a.client_name),
      ['Existente']
    );
  });

  test('archivo sin arreglo → 400', async () => {
    await request(app).post('/api/backup/import').send({ mode: 'append' }).expect(400);
  });
});

describe('Configuración', () => {
  test('la contraseña SMTP se devuelve enmascarada y no se pisa con ********', async () => {
    await request(app)
      .put('/api/settings')
      .send({ smtp_user: 'demo@example.com', smtp_pass: 'clave-falsa' })
      .expect(200);
    const res = await request(app).get('/api/settings').expect(200);
    assert.equal(res.body.smtp_pass, '********');

    await request(app).put('/api/settings').send({ smtp_pass: '********' }).expect(200);
    const stored = (await h.get("SELECT value FROM settings WHERE key='smtp_pass'")).value;
    assert.equal(stored, 'clave-falsa');

    // dejar la base sin credenciales para el resto de pruebas
    await h.setSetting('smtp_user', '');
    await h.setSetting('smtp_pass', '');
  });
});
