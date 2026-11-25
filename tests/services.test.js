const { after, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { cleanup, clearAppointments, insertAppointment } = require('./helpers');
const appointments = require('../src/services/appointments');

beforeEach(clearAppointments);
after(cleanup);

test('lista por rango inclusivo, estado y búsqueda literal', () => {
  const match = insertAppointment({ client_name: 'Ana 100%', status: 'confirmada' });
  insertAppointment({ client_name: 'Ana 100%', date: '2030-01-16', status: 'confirmada' });
  insertAppointment({ client_name: 'Ana 100' });
  assert.deepEqual(
    appointments.list({ from: match.date, to: match.date, status: 'confirmada', q: 'ANA 100%' }),
    [match]
  );
  assert.throws(
    () => appointments.list({ from: '2030-01-16', to: '2030-01-15' }),
    appointments.ValidationError
  );
});

test('busca contactos sin duplicar el mismo nombre, negocio, teléfono y correo', () => {
  const contact = {
    client_name: 'Ana',
    business_name: 'Panadería La Espiga',
    phone: '3001234567',
    email: 'ana@example.com',
  };
  insertAppointment(contact);
  insertAppointment({ ...contact, time: '11:00' });
  insertAppointment({ client_name: 'Laura', email: 'laura@example.com' });
  assert.deepEqual(appointments.findClients('ANA@'), [contact]);
  assert.deepEqual(appointments.findClients('300123'), [contact]);
  assert.deepEqual(appointments.findClients('espiga'), [contact]);
});

test('crea y edita el nombre del negocio, y la lista lo busca', () => {
  const created = appointments.create({
    client_name: 'Carlos',
    business_name: '  Ferretería El Tornillo ',
    date: '2030-01-15',
    time: '10:00',
  });
  assert.equal(created.business_name, 'Ferretería El Tornillo');
  assert.deepEqual(
    appointments.list({ q: 'tornillo' }).map((a) => a.id),
    [created.id]
  );
  const edited = appointments.update(created.id, { business_name: 'Ferretería Central' });
  assert.equal(edited.business_name, 'Ferretería Central');
  assert.throws(
    () => appointments.update(created.id, { business_name: 'x'.repeat(121) }),
    appointments.ValidationError
  );
});

test('el servicio valida los cambios y distingue las citas inexistentes', () => {
  assert.throws(() => appointments.create({}), appointments.ValidationError);
  const original = insertAppointment({ reminder_24: 1 });
  assert.throws(() => appointments.update(original.id, { date: '2030-02-31' }), {
    errors: { date: 'La fecha debe tener el formato AAAA-MM-DD y existir en el calendario.' },
  });
  assert.throws(
    () => appointments.setContacted(original.id, 'tal vez'),
    appointments.ValidationError
  );
  assert.deepEqual(appointments.get(original.id), original);
  appointments.remove(original.id);
  assert.throws(() => appointments.complete(original.id), appointments.NotFoundError);
});
