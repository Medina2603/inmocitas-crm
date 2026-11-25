/**
 * db.js
 * ---------------------------------------------------------------------------
 * Capa de persistencia local con SQLite (better-sqlite3).
 *
 * La base de datos vive como un archivo físico en /data/inmocitas.db.
 * Nada se borra al cerrar el programa: el archivo permanece en disco.
 * Solo el usuario elimina citas (endpoint DELETE explícito).
 * ---------------------------------------------------------------------------
 */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// Carpeta donde se guarda el archivo .db (se crea si no existe).
// INMOCITAS_DATA_DIR permite usar otra carpeta (p. ej. una temporal en pruebas)
// sin tocar la base real en /data.
const DATA_DIR = process.env.INMOCITAS_DATA_DIR
  ? path.resolve(process.env.INMOCITAS_DATA_DIR)
  : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'inmocitas.db');
const db = new Database(DB_PATH);

// Mejor concurrencia/seguridad para una app local
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ----------------------------- ESQUEMA ----------------------------------- */
db.exec(`
  CREATE TABLE IF NOT EXISTS appointments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    client_name   TEXT    NOT NULL,           -- persona de contacto
    business_name TEXT    DEFAULT '',         -- negocio que se visita
    phone         TEXT    DEFAULT '',
    email         TEXT    DEFAULT '',
    address       TEXT    DEFAULT '',
    date          TEXT    NOT NULL,           -- YYYY-MM-DD
    time          TEXT    NOT NULL,           -- HH:MM (24h)
    notes         TEXT    DEFAULT '',
    status        TEXT    DEFAULT 'pendiente',-- pendiente|confirmada|completada|cancelada
    contacted     INTEGER DEFAULT 0,          -- 0 = no contactado, 1 = contactado
    reminder_24   INTEGER DEFAULT 0,
    reminder_2    INTEGER DEFAULT 0,
    reminder_30   INTEGER DEFAULT 0,
    call_alert    INTEGER DEFAULT 0,
    created_at    TEXT    DEFAULT (datetime('now','localtime')),
    updated_at    TEXT    DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT DEFAULT ''
  );

  -- Registro de cada turno del asistente de IA (auditoría y métricas)
  CREATE TABLE IF NOT EXISTS agent_logs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at        TEXT    DEFAULT (datetime('now','localtime')),
    provider          TEXT    DEFAULT '',
    model             TEXT    DEFAULT '',
    user_message      TEXT    DEFAULT '',
    reply             TEXT    DEFAULT '',
    tool_calls        TEXT    DEFAULT '[]', -- JSON: [{ name, args, ok, error? }]
    pending_action    TEXT    DEFAULT '',   -- resumen de la acción propuesta, si hubo
    prompt_tokens     INTEGER DEFAULT 0,
    completion_tokens INTEGER DEFAULT 0,
    duration_ms       INTEGER DEFAULT 0,
    error             TEXT    DEFAULT ''
  );
`);

/* ----------------------------- MIGRACIONES -------------------------------- */
// Bases creadas antes de existir una columna: se agrega sin perder datos.
const columns = db
  .prepare('PRAGMA table_info(appointments)')
  .all()
  .map((c) => c.name);
if (!columns.includes('business_name')) {
  db.exec("ALTER TABLE appointments ADD COLUMN business_name TEXT DEFAULT ''");
}

/* --------------------------- VALORES POR DEFECTO -------------------------- */
const defaultSettings = {
  advisor_name: 'Asesor comercial',
  advisor_email: '',
  advisor_phone: '',
  smtp_user: '',
  smtp_pass: '',
  notify_on_create: '1',
  reminders_enabled: '1',
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(defaultSettings)) insertSetting.run(k, v);

/* --------------------------- SEMILLA DE DEMO ------------------------------ */
// Solo en el primer arranque (tabla vacía). Datos de ejemplo para que el
// dashboard se vea poblado desde el minuto cero.
const count = db.prepare('SELECT COUNT(*) AS n FROM appointments').get().n;
if (count === 0) {
  const pad = (n) => String(n).padStart(2, '0');
  const dStr = (offsetDays) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const seed = db.prepare(`
    INSERT INTO appointments
      (client_name, business_name, phone, email, address, date, time, notes, status, contacted)
    VALUES (@client_name,@business_name,@phone,@email,@address,@date,@time,@notes,@status,@contacted)
  `);
  const rows = [
    {
      client_name: 'María Fernanda Gómez',
      business_name: 'Panadería La Espiga',
      phone: '+57 310 555 0182',
      email: 'maria.gomez@example.com',
      address: 'Cra. 7 #71-21, Local 2, Bogotá',
      date: dStr(0),
      time: '10:30',
      notes: 'Usa caja registradora manual. Interesada en inventario y facturación electrónica.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      client_name: 'Carlos Ramírez',
      business_name: 'Ferretería El Tornillo',
      phone: '+57 320 555 7741',
      email: 'carlos.ramirez@example.com',
      address: 'Calle 100 #11-60, Local 5, Bogotá',
      date: dStr(0),
      time: '15:00',
      notes: 'Primera visita. Llevar demo del módulo de inventario.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      client_name: 'Laura Jiménez',
      business_name: 'Restaurante Sazón Criollo',
      phone: '+57 315 555 2290',
      email: 'laura.jimenez@example.com',
      address: 'Av. 19 #120-71, Bogotá',
      date: dStr(1),
      time: '09:00',
      notes: 'Segunda visita: quiere ver comandas en tablet y cierre de caja.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      client_name: 'Andrés Torres',
      business_name: 'Droguería Salud Total',
      phone: '+57 301 555 8810',
      email: 'andres.torres@example.com',
      address: 'Cra. 15 #93-75, Bogotá',
      date: dStr(2),
      time: '11:00',
      notes: 'Tiene 3 sedes. Preguntar por licencias multi-sucursal.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      client_name: 'Diana Castaño',
      business_name: 'Boutique Aurora',
      phone: '+57 312 555 4455',
      email: 'diana.castano@example.com',
      address: 'Calle 26 #68-35, Local 14, Bogotá',
      date: dStr(4),
      time: '16:30',
      notes: 'Esperando aprobación del socio para la propuesta.',
      status: 'pendiente',
      contacted: 1,
    },
    {
      client_name: 'Julián Mejía',
      business_name: 'Papelería Mundo Escolar',
      phone: '+57 318 555 9032',
      email: 'julian.mejia@example.com',
      address: 'Cra. 11 #82-01, Bogotá',
      date: dStr(-2),
      time: '14:00',
      notes: 'Cierre exitoso. Firmó plan anual.',
      status: 'completada',
      contacted: 1,
    },
    {
      client_name: 'Paola Rincón',
      business_name: 'Minimercado Don Pepe',
      phone: '+57 304 555 1188',
      email: 'paola.rincon@example.com',
      address: 'Calle 53 #25-40, Bogotá',
      date: dStr(-5),
      time: '10:00',
      notes: 'El local estaba cerrado. Reagendar.',
      status: 'cancelada',
      contacted: 1,
    },
  ];
  const tx = db.transaction((items) => items.forEach((r) => seed.run(r)));
  tx(rows);
  console.log('  ✓ Base de datos creada y poblada con citas de ejemplo.');
}

module.exports = db;
