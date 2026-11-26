const { after, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { cleanup, clearAppointments, insertAppointment } = require('./helpers');
const appointments = require('../src/services/appointments');

beforeEach(clearAppointments);
after(cleanup);

test('lista por rango inclusivo, estado y búsqueda literal', async () => {
  const match = await insertAppointment({ client_name: 'Ana 100%', status: 'confirmada' });
  await insertAppointment({ client_name: 'Ana 100%', date: '2030-01-16', status: 'confirmada' });
  await insertAppointment({ client_name: 'Ana 100' });
  assert.deepEqual(
    await appointments.list({
      from: match.date,
      to: match.date,
      status: 'confirmada',
      q: 'ANA 100%',
    }),
    [match]
  );
  await assert.rejects(
    () => appointments.list({ from: '2030-01-16', to: '2030-01-15' }),
    appointments.ValidationError
  );
});

test('busca contactos sin duplicar el mismo nombre, negocio, teléfono y correo', async () => {
  const contact = {
    client_name: 'Ana',
    business_name: 'Panadería La Espiga',
    phone: '3001234567',
    email: 'ana@example.com',
  };
  await insertAppointment(contact);
  await insertAppointment({ ...contact, time: '11:00' });
  await insertAppointment({ client_name: 'Laura', email: 'laura@example.com' });
  assert.deepEqual(await appointments.findClients('ANA@'), [contact]);
  assert.deepEqual(await appointments.findClients('300123'), [contact]);
  assert.deepEqual(await appointments.findClients('espiga'), [contact]);
});

test('crea y edita el nombre del negocio, y la lista lo busca', async () => {
  const created = await appointments.create({
    client_name: 'Carlos',
    business_name: '  Ferretería El Tornillo ',
    date: '2030-01-15',
    time: '10:00',
  });
  assert.equal(created.business_name, 'Ferretería El Tornillo');
  assert.deepEqual(
    (await appointments.list({ q: 'tornillo' })).map((a) => a.id),
    [created.id]
  );
  const edited = await appointments.update(created.id, { business_name: 'Ferretería Central' });
  assert.equal(edited.business_name, 'Ferretería Central');
  await assert.rejects(
    () => appointments.update(created.id, { business_name: 'x'.repeat(121) }),
    appointments.ValidationError
  );
});

test('el servicio valida los cambios y distingue las citas inexistentes', async () => {
  await assert.rejects(() => appointments.create({}), appointments.ValidationError);
  const original = await insertAppointment({ reminder_24: 1 });
  await assert.rejects(() => appointments.update(original.id, { date: '2030-02-31' }), {
    errors: { date: 'La fecha debe tener el formato AAAA-MM-DD y existir en el calendario.' },
  });
  await assert.rejects(
    () => appointments.setContacted(original.id, 'tal vez'),
    appointments.ValidationError
  );
  assert.deepEqual(await appointments.get(original.id), original);
  await appointments.remove(original.id);
  await assert.rejects(() => appointments.complete(original.id), appointments.NotFoundError);
});

test('emite "changed" al modificar, para refrescar el programador', async () => {
  let n = 0;
  const on = () => n++;
  appointments.events.on('changed', on);
  const a = await appointments.create({ business_name: 'X', date: '2030-01-15', time: '10:00' });
  await appointments.update(a.id, { notes: 'y' });
  await appointments.remove(a.id);
  appointments.events.off('changed', on);
  assert.equal(n, 3);
});
