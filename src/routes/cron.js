/**
 * routes/cron.js — Revisión de recordatorios disparada desde afuera.
 *
 *   GET /api/cron/tick?key=CRON_SECRET     (o cabecera  X-Cron-Key: CRON_SECRET)
 *
 * En hostings gratis que "duermen" la app (Render), un servicio externo
 * (cron-job.org) llama esta URL cada 10 minutos: la mantiene despierta y,
 * además, ejecuta la revisión de recordatorios. No toca la base salvo que haya
 * avisos por enviar (ver scheduler.js). Sin CRON_SECRET la ruta no existe.
 */
const crypto = require('crypto');
const express = require('express');
const scheduler = require('../scheduler');

const router = express.Router();

const same = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash('sha256').update(String(a)).digest(),
    crypto.createHash('sha256').update(String(b)).digest()
  );

router.get('/tick', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(404).json({ error: 'No disponible.' });
  const key = req.get('x-cron-key') || req.query.key || '';
  if (!same(key, secret)) return res.status(401).json({ error: 'Clave inválida.' });
  await scheduler.safeTick();
  res.json({ ok: true, ...scheduler.stats });
});

module.exports = router;
