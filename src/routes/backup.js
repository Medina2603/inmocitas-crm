/**
 * routes/backup.js — Respaldo y restauración.
 *   · GET  /api/backup/export  → descarga un JSON con todas las citas.
 *   · POST /api/backup/import  → restaura desde un JSON (reemplaza o agrega).
 */
const express = require('express');
const db = require('../db');

const router = express.Router();

/* Exportar: devuelve un archivo JSON descargable */
router.get('/export', (req, res) => {
  const appointments = db
    .prepare('SELECT * FROM appointments ORDER BY id ASC')
    .all();
  const payload = {
    app: 'inmocitas-crm',
    version: 1,
    exported_at: new Date().toISOString(),
    appointments,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="respaldo-citas-${stamp}.json"`
  );
  res.send(JSON.stringify(payload, null, 2));
});

/* Importar: body = { appointments:[...], mode:'replace'|'append' } */
router.post('/import', (req, res) => {
  const b = req.body || {};
  const list = Array.isArray(b.appointments) ? b.appointments : null;
  if (!list) {
    return res
      .status(400)
      .json({ error: 'Archivo inválido: falta el arreglo "appointments".' });
  }
  const mode = b.mode === 'replace' ? 'replace' : 'append';

  const insert = db.prepare(`
    INSERT INTO appointments
      (client_name, phone, email, address, date, time, notes, status, contacted)
    VALUES (?,?,?,?,?,?,?,?,?)
  `);

  const tx = db.transaction(() => {
    if (mode === 'replace') db.prepare('DELETE FROM appointments').run();
    let n = 0;
    for (const a of list) {
      if (!a.client_name || !a.date || !a.time) continue;
      insert.run(
        a.client_name,
        a.phone || '',
        a.email || '',
        a.address || '',
        a.date,
        a.time,
        a.notes || '',
        a.status || 'pendiente',
        a.contacted ? 1 : 0
      );
      n++;
    }
    return n;
  });

  const imported = tx();
  res.json({ ok: true, imported, mode });
});

module.exports = router;
