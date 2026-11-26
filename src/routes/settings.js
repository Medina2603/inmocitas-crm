/**
 * routes/settings.js — Configuración (correo del negocio, SMTP) + prueba de correo.
 */
const express = require('express');
const settings = require('../services/settings');
const mailer = require('../mailer');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

/* GET /api/settings — la contraseña se devuelve enmascarada */
router.get(
  '/',
  wrap(async (req, res) => {
    const out = await settings.getAll();
    out.smtp_pass = out.smtp_pass ? '********' : '';
    out.mail_provider = mailer.provider();
    res.json(out);
  })
);

/* PUT /api/settings — guarda solo claves permitidas */
router.put(
  '/',
  wrap(async (req, res) => {
    await settings.save(req.body || {});
    res.json({ ok: true });
  })
);

/* POST /api/settings/test — envía un correo de prueba */
router.post(
  '/test',
  wrap(async (req, res) => {
    const s = await settings.getAll();
    const to = s.advisor_email || s.smtp_user;
    if (!to) {
      return res
        .status(400)
        .json({ ok: false, message: 'Configura primero el correo del negocio.' });
    }
    const result = await mailer.sendMail({
      to,
      subject: 'Prueba de correo — Visitas CRM',
      html: '<p>¡Tu configuración de correo funciona correctamente! 🎉</p>',
    });
    res.status(result.ok ? 200 : 400).json(result);
  })
);

module.exports = router;
