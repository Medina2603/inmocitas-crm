/**
 * services/appointments.js — Operaciones de visitas (las usan la API REST y el
 * asistente). Asíncronas y con SQL común a SQLite y PostgreSQL.
 *
 * Emite `changed` en `events` cada vez que se modifica una visita, para que el
 * programador de recordatorios refresque su copia en memoria sin consultar la
 * base cada minuto.
 */
const { EventEmitter } = require('events');
const db = require('../db');
const { validateAppointment, isValidDate, VALID_STATUS, NAME_REQUIRED } = require('../validation');

const events = new EventEmitter();
const changed = () => events.emit('changed');

class ValidationError extends Error {
  constructor(errors) {
    super(Object.values(errors).join(' '));
    this.errors = errors;
  }
}

class NotFoundError extends Error {
  constructor() {
    super('Cita no encontrada.');
  }
}

async function get(id, q = db) {
  const row = await q.get('SELECT * FROM appointments WHERE id = ?', [Number(id) || 0]);
  if (!row) throw new NotFoundError();
  return row;
}

function searchText(q) {
  if (typeof q !== 'string') throw new ValidationError({ q: 'La búsqueda debe ser texto.' });
  return q.trim();
}

/** Texto para LIKE: en minúsculas y con %, _ y \ escapados (búsqueda literal). */
const likePattern = (q) => `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

async function list({ from = null, to = null, status = null, q = '' } = {}) {
  const errors = {};
  for (const [field, date] of Object.entries({ from, to })) {
    if (date !== null && (typeof date !== 'string' || !isValidDate(date))) {
      errors[field] = 'La fecha debe ser válida y tener el formato AAAA-MM-DD.';
    }
  }
  if (from && to && from > to)
    errors.to ??= 'La fecha final debe ser igual o posterior a la inicial.';
  if (status !== null && !VALID_STATUS.includes(status)) errors.status = 'El estado no es válido.';
  if (Object.keys(errors).length) throw new ValidationError(errors);

  const where = [];
  const params = [];
  const add = (clause, ...values) => {
    where.push(clause);
    params.push(...values);
  };
  if (from) add('date >= ?', from);
  if (to) add('date <= ?', to);
  if (status) add('status = ?', status);
  const text = searchText(q);
  if (text) {
    const cols = ['client_name', 'business_name', 'phone', 'email', 'address'];
    where.push(`(${cols.map((c) => `LOWER(${c}) LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    params.push(...cols.map(() => likePattern(text)));
  }
  return db.all(
    `SELECT * FROM appointments ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY date ASC, time ASC, id ASC`,
    params
  );
}

function validated(data, options) {
  const result = validateAppointment(data, options);
  if (!result.ok) throw new ValidationError(result.errors);
  return result.values;
}

async function create(data) {
  const b = validated(data);
  const now = db.nowLocal();
  const row = await db.get(
    `INSERT INTO appointments
      (client_name, business_name, phone, email, address, date, time, notes, status, contacted,
       created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`,
    [
      b.client_name || '',
      b.business_name || '',
      b.phone || '',
      b.email || '',
      b.address || '',
      b.date,
      b.time,
      b.notes || '',
      b.status || 'pendiente',
      b.contacted || 0,
      now,
      now,
    ]
  );
  changed();
  return row;
}

async function update(id, data) {
  const b = validated(data, { partial: true });
  const row = await db.tx(async (t) => {
    const existing = await get(id, t);
    const clientName = b.client_name ?? existing.client_name;
    const businessName = b.business_name ?? existing.business_name;
    if (!clientName && !businessName) throw new ValidationError({ client_name: NAME_REQUIRED });
    const date = b.date ?? existing.date;
    const time = b.time ?? existing.time;

    // Si la cita se reprograma, los avisos ya enviados dejan de ser válidos:
    // se reinician las banderas para que el scheduler los vuelva a enviar.
    const rescheduled = date !== existing.date || time !== existing.time;
    const flags = rescheduled
      ? { reminder_24: 0, reminder_2: 0, reminder_30: 0, call_alert: 0 }
      : existing;

    return t.get(
      `UPDATE appointments SET
         client_name=?, business_name=?, phone=?, email=?, address=?, date=?, time=?, notes=?,
         status=?, contacted=?, reminder_24=?, reminder_2=?, reminder_30=?, call_alert=?,
         updated_at=?
       WHERE id=? RETURNING *`,
      [
        clientName,
        businessName,
        b.phone ?? existing.phone,
        b.email ?? existing.email,
        b.address ?? existing.address,
        date,
        time,
        b.notes ?? existing.notes,
        b.status ?? existing.status,
        b.contacted ?? existing.contacted,
        flags.reminder_24,
        flags.reminder_2,
        flags.reminder_30,
        flags.call_alert,
        db.nowLocal(),
        existing.id,
      ]
    );
  });
  changed();
  return row;
}

async function complete(id) {
  const row = await db.get(
    "UPDATE appointments SET status='completada', updated_at=? WHERE id=? RETURNING *",
    [db.nowLocal(), Number(id) || 0]
  );
  if (!row) throw new NotFoundError();
  changed();
  return row;
}

async function setContacted(id, contacted) {
  const values = validated({ contacted }, { partial: true });
  if (values.contacted === undefined) {
    throw new ValidationError({ contacted: 'El campo "contactado" debe ser verdadero o falso.' });
  }
  const row = await db.get(
    'UPDATE appointments SET contacted=?, updated_at=? WHERE id=? RETURNING *',
    [values.contacted, db.nowLocal(), Number(id) || 0]
  );
  if (!row) throw new NotFoundError();
  changed();
  return row;
}

/** Marca una bandera de aviso como enviada (la usa el scheduler). */
async function markSent(id, flag) {
  if (!['reminder_24', 'reminder_2', 'reminder_30', 'call_alert'].includes(flag)) {
    throw new Error(`Bandera desconocida: ${flag}`);
  }
  await db.run(`UPDATE appointments SET ${flag} = 1 WHERE id = ?`, [id]);
}

async function remove(id) {
  const result = await db.run('DELETE FROM appointments WHERE id = ?', [Number(id) || 0]);
  if (!result.changes) throw new NotFoundError();
  changed();
  return { ok: true, id: Number(id) };
}

async function findClients(q = '') {
  const text = searchText(q);
  const cols = ['client_name', 'business_name', 'phone', 'email'];
  const where = text
    ? `WHERE ${cols.map((c) => `LOWER(${c}) LIKE ? ESCAPE '\\'`).join(' OR ')}`
    : '';
  return db.all(
    `SELECT DISTINCT client_name, business_name, phone, email FROM appointments ${where}
     ORDER BY business_name, client_name, phone, email`,
    text ? cols.map(() => likePattern(text)) : []
  );
}

/** Reemplaza o agrega visitas ya validadas (importación de respaldos). */
async function importMany(rows, { replace = false } = {}) {
  const now = db.nowLocal();
  await db.tx(async (t) => {
    if (replace) await t.run('DELETE FROM appointments');
    for (const a of rows) {
      await t.run(
        `INSERT INTO appointments
          (client_name, business_name, phone, email, address, date, time, notes, status,
           contacted, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          a.client_name || '',
          a.business_name || '',
          a.phone || '',
          a.email || '',
          a.address || '',
          a.date,
          a.time,
          a.notes || '',
          a.status || 'pendiente',
          a.contacted || 0,
          now,
          now,
        ]
      );
    }
  });
  changed();
  return rows.length;
}

module.exports = {
  list,
  get,
  create,
  update,
  remove,
  complete,
  setContacted,
  markSent,
  findClients,
  importMany,
  events,
  ValidationError,
  NotFoundError,
};
