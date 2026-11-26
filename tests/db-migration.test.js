/**
 * Una base creada antes de existir business_name debe abrirse sin perder datos.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

test('agrega business_name a una base antigua y conserva las citas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inmocitas-migra-'));
  try {
    const old = new Database(path.join(dir, 'inmocitas.db'));
    old.exec(`CREATE TABLE appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, client_name TEXT NOT NULL,
      phone TEXT DEFAULT '', email TEXT DEFAULT '', address TEXT DEFAULT '',
      date TEXT NOT NULL, time TEXT NOT NULL, notes TEXT DEFAULT '',
      status TEXT DEFAULT 'pendiente', contacted INTEGER DEFAULT 0,
      reminder_24 INTEGER DEFAULT 0, reminder_2 INTEGER DEFAULT 0,
      reminder_30 INTEGER DEFAULT 0, call_alert INTEGER DEFAULT 0,
      created_at TEXT, updated_at TEXT)`);
    old
      .prepare('INSERT INTO appointments (client_name, date, time) VALUES (?,?,?)')
      .run('Cliente antiguo', '2030-01-01', '09:00');
    old.close();

    process.env.INMOCITAS_DATA_DIR = dir;
    delete process.env.DATABASE_URL; // prueba específica de SQLite
    const db = require('../src/db');
    await db.ready;
    const rows = await db.all('SELECT client_name, business_name FROM appointments');
    assert.deepEqual(rows, [{ client_name: 'Cliente antiguo', business_name: '' }]);
    await db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
