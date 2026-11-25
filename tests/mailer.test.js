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

test('escapeHtml neutraliza HTML en los datos del cliente', () => {
  assert.equal(
    mailer.escapeHtml('<b>"Tienda" & Co\'</b>'),
    '&lt;b&gt;&quot;Tienda&quot; &amp; Co&#39;&lt;/b&gt;'
  );
});

test('la alerta de llamada usa el negocio y escapa sus datos', async (t) => {
  h.setSetting('advisor_email', 'negocio@example.com');
  // Se intercepta el transporte de Nodemailer: no sale ningún correo.
  const nodemailer = require('nodemailer');
  const sent = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (opts) => sent.push(opts),
  }));
  h.setSetting('smtp_user', 'demo@example.com');
  h.setSetting('smtp_pass', 'clave-falsa');
  await mailer.sendCallAlert({
    client_name: 'Ana <script>',
    business_name: 'Ferretería El Tornillo',
    phone: '3001234567',
    email: '',
    address: 'Calle 1',
    date: '2030-01-15',
    time: '10:00',
    status: 'pendiente',
    notes: '',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'negocio@example.com');
  assert.match(sent[0].subject, /Ferretería El Tornillo \(Ana <script>\)/);
  assert.doesNotMatch(sent[0].html, /<script>/);
  assert.match(sent[0].html, /Ana &lt;script&gt;/);
  h.setSetting('smtp_user', '');
  h.setSetting('smtp_pass', '');
});
