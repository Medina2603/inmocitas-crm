/**
 * routes/backup.js — Respaldo y restauración.
 *   · GET  /api/backup/export  → descarga un JSON con todas las citas.
 *   · POST /api/backup/import  → restaura desde un JSON (reemplaza o agrega).
 */
const express = require('express');
const db = require('../db');
const { validateAppointment } = require('../validation');

const router = express.Router();

/* Exportar: devuelve un archivo JSON descargable */
router.get('/export', (req, res) => {
  const appointments = db.prepare('SELECT * FROM appointments ORDER BY id ASC').all();
  const payload = {
    app: 'inmocitas-crm',
    version: 1,
    exported_at: new Date().toISOString(),
    appointments,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="respaldo-citas-${stamp}.json"`);
  res.send(JSON.stringify(payload, null, 2));
});

/* Importar: body = { appointments:[...], mode:'replace'|'append' } */
router.post('/import', (req, res) => {
  const b = req.body || {};
  const list = Array.isArray(b.appointments) ? b.appointments : null;
  if (!list) {
    return res.status(400).json({ error: 'Archivo inválido: falta el arreglo "appointments".' });
  }
  const mode = b.mode === 'replace' ? 'replace' : 'append';

  // Validar todas las filas antes de tocar la base.
  const valid = [];
  const invalid = [];
  list.forEach((a, i) => {
    const v = validateAppointment(a);
    if (v.ok) valid.push(v.values);
    else invalid.push({ row: i + 1, error: Object.values(v.errors).join(' ') });
  });

  // Reemplazar con filas inválidas borraría citas sin restaurarlas todas:
  // se rechaza completo y no se modifica nada.
  if (mode === 'replace' && invalid.length) {
    const first = invalid[0];
    return res.status(400).json({
      error:
        `El respaldo tiene ${invalid.length} cita(s) inválida(s); no se reemplazó nada. ` +
        `Fila ${first.row}: ${first.error}`,
      invalid: invalid.slice(0, 20),
    });
  }

  const insert = db.prepare(`
    INSERT INTO appointments
      (client_name, business_name, phone, email, address, date, time, notes, status, contacted)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `);

  const tx = db.transaction(() => {
    if (mode === 'replace') db.prepare('DELETE FROM appointments').run();
    for (const a of valid) {
      insert.run(
        a.client_name,
        a.business_name || '',
        a.phone || '',
        a.email || '',
        a.address || '',
        a.date,
        a.time,
        a.notes || '',
        a.status || 'pendiente',
        a.contacted || 0
      );
    }
    return valid.length;
  });

  const imported = tx();
  res.json({
    ok: true,
    imported,
    skipped: invalid.length,
    invalid: invalid.slice(0, 20),
    mode,
  });
});

module.exports = router;
