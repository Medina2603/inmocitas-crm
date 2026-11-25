/**
 * validation.js — Validación y normalización de los datos de una cita.
 *
 * validateAppointment(body, { partial })
 *   · partial = false (crear): date y time son obligatorios, y al menos uno de
 *     business_name (negocio) o client_name (persona de contacto).
 *   · partial = true  (editar): solo se validan los campos presentes.
 *
 * Devuelve { ok, errors, values }:
 *   · errors: { campo: 'mensaje' } con el primer problema de cada campo.
 *   · values: solo los campos presentes, ya normalizados (texto recortado,
 *     hora en HH:MM, contacted en 0/1). Los campos ausentes no aparecen.
 *
 * Un campo se considera "ausente" si es undefined o null (igual que el `??`
 * que usa PUT para conservar el valor existente).
 */

const VALID_STATUS = ['pendiente', 'confirmada', 'completada', 'cancelada'];

const LIMITS = {
  client_name: 120,
  business_name: 120,
  phone: 40,
  email: 254,
  address: 200,
  notes: 2000,
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isMissing = (v) => v === undefined || v === null;

const NAME_REQUIRED = 'Escribe el nombre del negocio o de la persona de contacto.';

/** true si `str` es una fecha YYYY-MM-DD que existe en el calendario. */
function isValidDate(str) {
  const m = DATE_RE.exec(str);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Devuelve la hora como HH:MM (acepta H:MM) o null si no es válida. */
function normalizeTime(str) {
  const m = TIME_RE.exec(str);
  if (!m) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Convierte true/false/1/0/"1"/"0"/"true"/"false" en 1/0; null si no aplica. */
function toFlag(v) {
  if (v === true || v === 1 || v === '1' || v === 'true') return 1;
  if (v === false || v === 0 || v === '0' || v === 'false') return 0;
  return null;
}

function validateAppointment(body, { partial = false } = {}) {
  const errors = {};
  const values = {};

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      errors: { body: 'El cuerpo de la petición debe ser un objeto JSON.' },
      values,
    };
  }

  // Texto libre: debe ser string (el teléfono también acepta número).
  const text = (field, label, { required = false, allowNumber = false } = {}) => {
    const raw = body[field];
    if (isMissing(raw)) {
      if (required && !partial) errors[field] = `${label} es obligatorio.`;
      return;
    }
    if (!(typeof raw === 'string' || (allowNumber && typeof raw === 'number'))) {
      errors[field] = `${label} debe ser texto.`;
      return;
    }
    const val = String(raw).trim();
    if (required && !val) {
      errors[field] = `${label} es obligatorio.`;
      return;
    }
    if (val.length > LIMITS[field]) {
      errors[field] = `${label} admite máximo ${LIMITS[field]} caracteres.`;
      return;
    }
    values[field] = val;
  };

  text('client_name', 'El nombre del contacto', {});
  text('business_name', 'El nombre del negocio', {});

  // Una visita necesita a quién se visita: el negocio, la persona o ambos.
  // En edición parcial, el servicio revisa la combinación con lo ya guardado.
  if (!partial && !errors.client_name && !errors.business_name) {
    if (!values.client_name && !values.business_name) {
      errors.client_name = NAME_REQUIRED;
    }
  }
  text('phone', 'El teléfono', { allowNumber: true });
  text('email', 'El correo', {});
  text('address', 'La dirección', {});
  text('notes', 'Las notas', {});

  if (values.phone) {
    const digits = values.phone.replace(/\D/g, '').length;
    if (digits < 7) errors.phone = 'El teléfono debe tener al menos 7 dígitos.';
  }
  if (values.email && !EMAIL_RE.test(values.email)) {
    errors.email = 'El correo no tiene un formato válido (ej. cliente@correo.com).';
  }

  // Fecha
  if (isMissing(body.date) || body.date === '') {
    if (!partial || body.date === '') errors.date = 'La fecha es obligatoria.';
  } else if (typeof body.date !== 'string' || !isValidDate(body.date.trim())) {
    errors.date = 'La fecha debe tener el formato AAAA-MM-DD y existir en el calendario.';
  } else {
    values.date = body.date.trim();
  }

  // Hora
  if (isMissing(body.time) || body.time === '') {
    if (!partial || body.time === '') errors.time = 'La hora es obligatoria.';
  } else {
    const t = typeof body.time === 'string' ? normalizeTime(body.time.trim()) : null;
    if (!t) errors.time = 'La hora debe tener el formato HH:MM en 24 horas (ej. 14:30).';
    else values.time = t;
  }

  // Estado
  if (!isMissing(body.status) && body.status !== '') {
    if (!VALID_STATUS.includes(body.status)) {
      errors.status = `El estado debe ser uno de: ${VALID_STATUS.join(', ')}.`;
    } else {
      values.status = body.status;
    }
  }

  // Contactado
  if (!isMissing(body.contacted)) {
    const flag = toFlag(body.contacted);
    if (flag === null) errors.contacted = 'El campo "contactado" debe ser verdadero o falso.';
    else values.contacted = flag;
  }

  return { ok: Object.keys(errors).length === 0, errors, values };
}

/** Respuesta 400 estándar: `error` legible para la UI + detalle por campo. */
function badRequest(res, errors) {
  return res.status(400).json({
    error: Object.values(errors).join(' '),
    errors,
  });
}

module.exports = {
  NAME_REQUIRED,
  validateAppointment,
  badRequest,
  VALID_STATUS,
  isValidDate,
  normalizeTime,
};
