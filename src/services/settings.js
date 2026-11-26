/**
 * services/settings.js — Ajustes clave/valor con caché en memoria.
 *
 * Los ajustes se leen en cada correo y en cada revisión de recordatorios; la
 * caché evita consultar la base (en Neon, despertarla) para algo que casi
 * nunca cambia. Se invalida al guardar.
 */
const { EventEmitter } = require('events');
const db = require('../db');

const ALLOWED = [
  'advisor_name',
  'advisor_email',
  'advisor_phone',
  'smtp_user',
  'smtp_pass',
  'notify_on_create',
  'reminders_enabled',
];

const events = new EventEmitter();
let cache = null;

async function getAll() {
  if (!cache) {
    const rows = await db.all('SELECT key, value FROM settings');
    cache = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
  return { ...cache };
}

/** Guarda solo claves permitidas. La contraseña vacía o enmascarada no se pisa. */
async function save(values = {}) {
  await db.tx(async (t) => {
    for (const key of ALLOWED) {
      if (!(key in values)) continue;
      if (key === 'smtp_pass' && (values[key] === '' || values[key] === '********')) continue;
      await t.run(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [key, String(values[key])]
      );
    }
  });
  invalidate();
}

function invalidate() {
  cache = null;
  events.emit('changed');
}

module.exports = { getAll, save, invalidate, events, ALLOWED };
