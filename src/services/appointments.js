const db = require('../db');
const { validateAppointment, isValidDate, VALID_STATUS, NAME_REQUIRED } = require('../validation');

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

function get(id) {
  const row = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!row) throw new NotFoundError();
  return row;
}

function searchText(q) {
  if (typeof q !== 'string') throw new ValidationError({ q: 'La búsqueda debe ser texto.' });
  return q.trim();
}

function list({ from = null, to = null, status = null, q = '' } = {}) {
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
  return db
    .prepare(
      `
    SELECT * FROM appointments
    WHERE (@from IS NULL OR date >= @from)
      AND (@to IS NULL OR date <= @to)
      AND (@status IS NULL OR status = @status)
      AND (@q = '' OR instr(lower(client_name), lower(@q)) > 0
        OR instr(lower(business_name), lower(@q)) > 0
        OR instr(phone, @q) > 0 OR instr(lower(email), lower(@q)) > 0
        OR instr(lower(address), lower(@q)) > 0)
    ORDER BY date ASC, time ASC
  `
    )
    .all({ from, to, status, q: searchText(q) });
}

function validated(data, options) {
  const result = validateAppointment(data, options);
  if (!result.ok) throw new ValidationError(result.errors);
  return result.values;
}

function create(data) {
  const b = validated(data);
  const status = b.status || 'pendiente';
  const info = db
    .prepare(
      `INSERT INTO appointments
        (client_name, business_name, phone, email, address, date, time, notes, status, contacted)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      b.client_name,
      b.business_name || '',
      b.phone || '',
      b.email || '',
      b.address || '',
      b.date,
      b.time,
      b.notes || '',
      status,
      b.contacted || 0
    );

  return get(info.lastInsertRowid);
}

const update = db.transaction((id, data) => {
  const existing = get(id);
  const b = validated(data, { partial: true });
  const status = b.status ?? existing.status;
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

  db.prepare(
    `UPDATE appointments SET
       client_name=?, business_name=?, phone=?, email=?, address=?, date=?, time=?, notes=?,
       status=?, contacted=?,
       reminder_24=?, reminder_2=?, reminder_30=?, call_alert=?,
       updated_at=datetime('now','localtime')
     WHERE id=?`
  ).run(
    clientName,
    businessName,
    b.phone ?? existing.phone,
    b.email ?? existing.email,
    b.address ?? existing.address,
    date,
    time,
    b.notes ?? existing.notes,
    status,
    b.contacted ?? existing.contacted,
    flags.reminder_24,
    flags.reminder_2,
    flags.reminder_30,
    flags.call_alert,
    id
  );
  return get(id);
});

function complete(id) {
  const row = db
    .prepare(
      `
    UPDATE appointments SET status='completada', updated_at=datetime('now','localtime')
    WHERE id=? RETURNING *
  `
    )
    .get(id);
  if (!row) throw new NotFoundError();
  return row;
}

function setContacted(id, contacted) {
  const values = validated({ contacted }, { partial: true });
  if (values.contacted === undefined) {
    throw new ValidationError({ contacted: 'El campo "contactado" debe ser verdadero o falso.' });
  }
  const row = db
    .prepare(
      `
    UPDATE appointments SET contacted=?, updated_at=datetime('now','localtime')
    WHERE id=? RETURNING *
  `
    )
    .get(values.contacted, id);
  if (!row) throw new NotFoundError();
  return row;
}

function remove(id) {
  const result = db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  if (!result.changes) throw new NotFoundError();
  return { ok: true, id: Number(id) };
}

function findClients(q = '') {
  return db
    .prepare(
      `
    SELECT DISTINCT client_name, business_name, phone, email FROM appointments
    WHERE @q = '' OR instr(lower(client_name), lower(@q)) > 0
      OR instr(lower(business_name), lower(@q)) > 0
      OR instr(phone, @q) > 0 OR instr(lower(email), lower(@q)) > 0
    ORDER BY business_name COLLATE NOCASE, client_name COLLATE NOCASE, phone, email
  `
    )
    .all({ q: searchText(q) });
}

module.exports = {
  list,
  get,
  create,
  update,
  remove,
  complete,
  setContacted,
  findClients,
  ValidationError,
  NotFoundError,
};
