/**
 * helpers.js — Base de datos temporal para los tests.
 *
 * Debe requerirse ANTES que cualquier módulo de src/: fija la base antes de
 * que db.js se cargue. node --test ejecuta cada archivo en su propio proceso,
 * así que cada archivo tiene su propia base.
 *
 *  · Por defecto: SQLite en una carpeta temporal (nunca data/inmocitas.db).
 *  · Con TEST_DATABASE_URL: PostgreSQL, en un esquema propio por archivo que se
 *    borra al final (así corren los mismos tests contra Postgres en CI).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inmocitas-test-'));
process.env.INMOCITAS_DATA_DIR = dir;
delete process.env.DATABASE_URL;
const pgSchema = process.env.TEST_DATABASE_URL
  ? `test_${crypto.randomBytes(6).toString('hex')}`
  : null;
if (pgSchema) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.PG_SCHEMA = pgSchema;
  process.env.SEED_DEMO = '1';
}

const db = require('../src/db');
const appointments = require('../src/services/appointments');
const settings = require('../src/services/settings');

const run = async (sql, params) => (await db.ready, db.run(sql, params));
const get = async (sql, params) => (await db.ready, db.get(sql, params));
const all = async (sql, params) => (await db.ready, db.all(sql, params));

/** Borra todas las citas (la base arranca con la semilla de demostración). */
async function clearAppointments() {
  await run('DELETE FROM appointments');
  appointments.events.emit('changed');
}

/** Inserta una cita directamente y devuelve la fila completa. */
async function insertAppointment(fields = {}) {
  const r = {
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
  const row = await get(
    `INSERT INTO appointments
      (client_name, business_name, phone, email, address, date, time, notes, status, contacted,
       reminder_24, reminder_2, reminder_30, call_alert)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`,
    [
      r.client_name,
      r.business_name,
      r.phone,
      r.email,
      r.address,
      r.date,
      r.time,
      r.notes,
      r.status,
      r.contacted,
      r.reminder_24 || 0,
      r.reminder_2 || 0,
      r.reminder_30 || 0,
      r.call_alert || 0,
    ]
  );
  appointments.events.emit('changed');
  return row;
}

async function setSetting(key, value) {
  await run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
  settings.invalidate();
}

async function cleanup() {
  await db.ready.catch(() => {});
  if (pgSchema) await db.exec(`DROP SCHEMA IF EXISTS ${pgSchema} CASCADE`);
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = {
  dir,
  db,
  run,
  get,
  all,
  clearAppointments,
  insertAppointment,
  setSetting,
  cleanup,
  isPostgres: !!pgSchema,
};
