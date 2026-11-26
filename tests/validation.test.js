const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { validateAppointment, isValidDate, normalizeTime } = require('../src/validation');

const BASE = { client_name: 'Ana', date: '2026-12-10', time: '14:30' };

describe('isValidDate', () => {
  test('acepta fechas reales', async () => {
    assert.equal(isValidDate('2026-12-10'), true);
    assert.equal(isValidDate('2028-02-29'), true); // bisiesto
  });
  test('rechaza fechas que no existen o con otro formato', async () => {
    for (const d of [
      '2026-02-31',
      '2027-02-29',
      '2026-13-01',
      '2026-00-10',
      '10/12/2026',
      '2026-1-5',
      '1999-01-01',
      '',
    ]) {
      assert.equal(isValidDate(d), false, d);
    }
  });
});

describe('normalizeTime', () => {
  test('normaliza H:MM a HH:MM', async () => {
    assert.equal(normalizeTime('9:05'), '09:05');
    assert.equal(normalizeTime('00:00'), '00:00');
    assert.equal(normalizeTime('23:59'), '23:59');
  });
  test('rechaza horas inválidas', async () => {
    for (const t of ['24:00', '12:60', '2:30 pm', '14:30:00', '1430', '']) {
      assert.equal(normalizeTime(t), null, t);
    }
  });
});

describe('validateAppointment (crear)', () => {
  test('acepta el mínimo y recorta textos', async () => {
    const v = validateAppointment({ ...BASE, client_name: '  Ana  ' });
    assert.equal(v.ok, true);
    assert.deepEqual(v.values, { client_name: 'Ana', date: '2026-12-10', time: '14:30' });
  });

  test('acepta solo el negocio sin persona de contacto', async () => {
    const v = validateAppointment({
      business_name: 'Ferretería',
      date: '2026-12-10',
      time: '10:00',
    });
    assert.equal(v.ok, true);
  });

  test('exige negocio o contacto, fecha y hora', async () => {
    const v = validateAppointment({});
    assert.equal(v.ok, false);
    assert.deepEqual(Object.keys(v.errors).sort(), ['client_name', 'date', 'time']);
  });

  test('valida correo, teléfono, estado y contactado', async () => {
    const v = validateAppointment({
      ...BASE,
      email: 'juan@',
      phone: '123',
      status: 'listo',
      contacted: 'quizás',
    });
    assert.deepEqual(Object.keys(v.errors).sort(), ['contacted', 'email', 'phone', 'status']);
  });

  test('acepta opcionales vacíos y normaliza contactado', async () => {
    const v = validateAppointment({ ...BASE, email: '', phone: '', status: '', contacted: true });
    assert.equal(v.ok, true);
    assert.equal(v.values.contacted, 1);
    assert.equal(v.values.status, undefined);
  });

  test('teléfono numérico se guarda como texto', async () => {
    const v = validateAppointment({ ...BASE, phone: 3105550182 });
    assert.equal(v.values.phone, '3105550182');
  });

  test('rechaza tipos incorrectos y textos muy largos', async () => {
    assert.ok(validateAppointment({ ...BASE, client_name: { a: 1 } }).errors.client_name);
    assert.ok(validateAppointment({ ...BASE, client_name: 'a'.repeat(121) }).errors.client_name);
    assert.ok(validateAppointment({ ...BASE, notes: 'a'.repeat(2001) }).errors.notes);
  });

  test('rechaza cuerpos que no son objeto', async () => {
    for (const b of [null, [1, 2], 'texto']) {
      assert.ok(validateAppointment(b).errors.body);
    }
  });
});

describe('validateAppointment (editar, parcial)', () => {
  test('solo valida los campos presentes', async () => {
    const v = validateAppointment({ notes: 'nueva nota' }, { partial: true });
    assert.equal(v.ok, true);
    assert.deepEqual(v.values, { notes: 'nueva nota' });
  });

  test('null se trata como ausente', async () => {
    const v = validateAppointment({ date: null, email: null }, { partial: true });
    assert.equal(v.ok, true);
    assert.deepEqual(v.values, {});
  });

  test('no permite vaciar fecha ni hora; el nombre lo revisa el servicio', async () => {
    const v = validateAppointment({ client_name: '', date: '', time: '' }, { partial: true });
    assert.deepEqual(Object.keys(v.errors).sort(), ['date', 'time']);
    assert.equal(v.values.client_name, '');
  });
});
