/**
 * routes/settings.js — Configuración local (SMTP, correo del negocio) + prueba de correo.
 */
const express = require('express');
const db = require('../db');
const mailer = require('../mailer');

const router = express.Router();

const ALLOWED = [
  'advisor_name',
  'advisor_email',
  'advisor_phone',
  'smtp_user',
  'smtp_pass',
  'notify_on_create',
  'reminders_enabled',
];

/* GET /api/settings — la contraseña se devuelve enmascarada */
router.get('/', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  out.smtp_pass = out.smtp_pass ? '********' : '';
  res.json(out);
});

/* PUT /api/settings — guarda solo claves permitidas */
router.put('/', (req, res) => {
  const b = req.body || {};
  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  const tx = db.transaction(() => {
    for (const key of ALLOWED) {
      if (key in b) {
        // No sobreescribir contraseña si llega enmascarada/vacía
        if (key === 'smtp_pass' && (b[key] === '' || b[key] === '********')) continue;
        upsert.run(key, String(b[key]));
      }
    }
  });
  tx();
  res.json({ ok: true });
});

/* POST /api/settings/test — envía un correo de prueba */
router.post('/test', async (req, res) => {
  const s = mailer.getSettings();
  const to = s.advisor_email || s.smtp_user;
  if (!to)
    return res.status(400).json({ ok: false, message: 'Configura primero el correo del negocio.' });
  const result = await mailer.sendMail({
    to,
    subject: 'Prueba de correo — Visitas CRM',
    html: '<p>¡Tu configuración de correo funciona correctamente! 🎉</p>',
  });
  res.status(result.ok ? 200 : 400).json(result);
});

module.exports = router;
