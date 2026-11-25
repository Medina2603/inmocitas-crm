const h = require('./helpers'); // primero: base temporal
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mailer = require('../src/mailer');

after(() => h.cleanup());

test('sendMail nunca lanza: sin SMTP devuelve { ok: false, message }', async () => {
  h.setSetting('smtp_user', '');
  h.setSetting('smtp_pass', '');
  const original = console.warn;
  console.warn = () => {}; // silenciar el aviso esperado
  try {
    const r = await mailer.sendMail({ to: 'a@example.com', subject: 's', html: '<p>x</p>' });
    assert.equal(r.ok, false);
    assert.match(r.message, /SMTP no configurado/);
  } finally {
    console.warn = original;
  }
});

test('buildICS genera un evento válido con la fecha y hora de la cita', () => {
  const ics = mailer.buildICS(
    { id: 7, client_name: 'Ana', date: '2030-03-10', time: '15:00', address: 'Calle 1', notes: '' },
    mailer.getSettings()
  );
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /DTSTART[^:\r\n]*:20300310T150000/);
  assert.match(ics, /END:VCALENDAR/);
});
