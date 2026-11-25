/**
 * helpers.js — Base SQLite temporal para los tests.
 *
 * Debe requerirse ANTES que cualquier módulo de src/: fija INMOCITAS_DATA_DIR
 * en una carpeta temporal nueva, así db.js nunca abre data/inmocitas.db.
 * node --test ejecuta cada archivo en su propio proceso, de modo que cada
 * archivo de pruebas tiene su propia base.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inmocitas-test-'));
process.env.INMOCITAS_DATA_DIR = dir;

const db = require('../src/db');

/** Borra todas las citas (la base arranca con la semilla de demostración). */
function clearAppointments() {
  db.prepare('DELETE FROM appointments').run();
}

/** Inserta una cita directamente y devuelve la fila completa. */
function insertAppointment(fields) {
  const row = {
    client_name: 'Cliente de prueba',
    business_name: '',
    phone: '',
    email: 'cliente@example.com',
    address: '',
    date: '2030-01-15',
    time: '10:00',
    notes: '',
    status: 'pendiente',
    contacted: 0,
    ...fields,
  };
  const info = db
    .prepare(
      `INSERT INTO appointments
        (client_name, business_name, phone, email, address, date, time, notes, status, contacted)
       VALUES (@client_name,@business_name,@phone,@email,@address,@date,@time,@notes,@status,@contacted)`
    )
    .run(row);
  return db.prepare('SELECT * FROM appointments WHERE id = ?').get(info.lastInsertRowid);
}

function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

function cleanup() {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = { dir, db, clearAppointments, insertAppointment, setSetting, cleanup };
