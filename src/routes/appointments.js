/**
 * routes/appointments.js — CRUD de citas + acciones rápidas.
 */
const express = require('express');
const db = require('../db');
const mailer = require('../mailer');

const router = express.Router();

const VALID_STATUS = ['pendiente', 'confirmada', 'completada', 'cancelada'];

function getOne(id) {
  return db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
}

/* GET /api/appointments  — lista completa (orden por fecha/hora) */
router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM appointments ORDER BY date ASC, time ASC')
    .all();
  res.json(rows);
});

/* GET /api/appointments/:id */
router.get('/:id', (req, res) => {
  const row = getOne(req.params.id);
  if (!row) return res.status(404).json({ error: 'Cita no encontrada.' });
  res.json(row);
});

/* POST /api/appointments — crea y (opcional) notifica al asesor */
router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.client_name || !b.date || !b.time) {
    return res
      .status(400)
      .json({ error: 'Cliente, fecha y hora son obligatorios.' });
  }
  const status = VALID_STATUS.includes(b.status) ? b.status : 'pendiente';
  const info = db
    .prepare(
      `INSERT INTO appointments
        (client_name, phone, email, address, date, time, notes, status, contacted)
       VALUES (?,?,?,?,?,?,?,?,?)`
    )
    .run(
      b.client_name,
      b.phone || '',
      b.email || '',
      b.address || '',
      b.date,
      b.time,
      b.notes || '',
      status,
      b.contacted ? 1 : 0
    );

  const created = getOne(info.lastInsertRowid);

  // Notificación al asesor + confirmación al cliente (no bloquean la respuesta)
  const settings = mailer.getSettings();
  const smtpConfigured = !!(settings.smtp_user && settings.smtp_pass);
  let mail = { ok: false, message: 'Notificación desactivada.' };
  let clientMail = { ok: false, skipped: true, message: 'Notificación desactivada.' };

  if (settings.notify_on_create === '1') {
    if (smtpConfigured) {
      [mail, clientMail] = await Promise.all([
        mailer.notifyNewAppointment(created),
        mailer.sendClientConfirmation(created, settings),
      ]);
    } else {
      mail = { ok: false, message: 'SMTP no configurado.' };
      clientMail = { ok: false, message: 'SMTP no configurado.' };
    }
  }

  res.status(201).json({ appointment: created, mail, clientMail });
});

/* PUT /api/appointments/:id — edición */
router.put('/:id', (req, res) => {
  const existing = getOne(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Cita no encontrada.' });
  const b = req.body || {};
  const status = VALID_STATUS.includes(b.status) ? b.status : existing.status;
  const date = b.date ?? existing.date;
  const time = b.time ?? existing.time;

  // Si la cita se reprograma, los avisos ya enviados dejan de ser válidos:
  // se reinician las banderas para que el scheduler los vuelva a enviar.
  const rescheduled = date !== existing.date || time !== existing.time;
  const flags = rescheduled
    ? { reminder_24: 0, reminder_2: 0, reminder_30: 0, call_alert: 0 }
    : existing;

  db.prepare(
    `UPDATE appointments SET
       client_name=?, phone=?, email=?, address=?, date=?, time=?, notes=?,
       status=?, contacted=?,
       reminder_24=?, reminder_2=?, reminder_30=?, call_alert=?,
       updated_at=datetime('now','localtime')
     WHERE id=?`
  ).run(
    b.client_name ?? existing.client_name,
    b.phone ?? existing.phone,
    b.email ?? existing.email,
    b.address ?? existing.address,
    date,
    time,
    b.notes ?? existing.notes,
    status,
    b.contacted != null ? (b.contacted ? 1 : 0) : existing.contacted,
    flags.reminder_24,
    flags.reminder_2,
    flags.reminder_30,
    flags.call_alert,
    req.params.id
  );
  res.json(getOne(req.params.id));
});

/* PATCH /api/appointments/:id/complete */
router.patch('/:id/complete', (req, res) => {
  const existing = getOne(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Cita no encontrada.' });
  db.prepare(
    `UPDATE appointments SET status='completada', updated_at=datetime('now','localtime') WHERE id=?`
  ).run(req.params.id);
  res.json(getOne(req.params.id));
});

/* PATCH /api/appointments/:id/contacted  body:{contacted:bool} */
router.patch('/:id/contacted', (req, res) => {
  const existing = getOne(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Cita no encontrada.' });
  const val = req.body && req.body.contacted ? 1 : 0;
  db.prepare(
    `UPDATE appointments SET contacted=?, updated_at=datetime('now','localtime') WHERE id=?`
  ).run(val, req.params.id);
  res.json(getOne(req.params.id));
});

/* DELETE /api/appointments/:id — solo por acción explícita del usuario */
router.delete('/:id', (req, res) => {
  const existing = getOne(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Cita no encontrada.' });
  db.prepare('DELETE FROM appointments WHERE id = ?').run(req.params.id);
  res.json({ ok: true, id: Number(req.params.id) });
});

module.exports = router;
