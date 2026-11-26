/**
 * tools.js — Herramientas que el modelo puede usar.
 *
 * Reglas:
 *  · Todas llaman a src/services/appointments.js: el modelo nunca escribe SQL.
 *  · Las de LECTURA se ejecutan de inmediato y devuelven datos compactos.
 *  · Las de ESCRITURA no se ejecutan: se validan y se preparan como una acción
 *    pendiente que el usuario confirma con un botón (guardrail determinístico,
 *    no depende de que el modelo "decida" pedir confirmación).
 */
const appointments = require('../services/appointments');
const { validateAppointment } = require('../validation');
const { human } = require('./dates');

const STATUS = ['pendiente', 'confirmada', 'completada', 'cancelada'];

const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, required },
  },
});
const str = (description) => ({ type: 'string', description });
const VISITA = {
  type: 'string',
  description:
    'A qué visita se refiere: nombre del negocio o de la persona (ej. "panadería La Espiga", "Carlos"), o su id',
};

const definitions = [
  fn(
    'buscar_visitas',
    'Busca visitas agendadas. Úsala para consultar la agenda o para encontrar el id de una visita antes de modificarla.',
    {
      texto: str(
        'Solo nombre de negocio o persona, teléfono o dirección. Nunca fechas ni palabras como hoy o mañana'
      ),
      desde: str('Fecha inicial AAAA-MM-DD (inclusive)'),
      hasta: str('Fecha final AAAA-MM-DD (inclusive)'),
      estado: { type: 'string', enum: STATUS, description: 'Filtrar por estado' },
    }
  ),
  fn(
    'buscar_cliente',
    'Busca negocios o contactos ya registrados para reutilizar sus datos.',
    {
      texto: str('Nombre del negocio, de la persona, teléfono o correo'),
    },
    ['texto']
  ),
  fn(
    'crear_visita',
    'Agenda una visita nueva. Requiere fecha, hora y el negocio o la persona de contacto.',
    {
      negocio: str('Nombre del negocio que se visita'),
      contacto: str('Persona de contacto en el negocio'),
      telefono: str('Teléfono del contacto'),
      correo: str('Correo del contacto'),
      direccion: str('Dirección del negocio'),
      fecha: str('Fecha AAAA-MM-DD'),
      hora: str('Hora HH:MM en 24 horas'),
      notas: str('Notas de la visita'),
    },
    ['fecha', 'hora']
  ),
  fn(
    'reprogramar_visita',
    'Cambia la fecha y/o la hora de una visita existente.',
    {
      visita: VISITA,
      fecha: str('Nueva fecha AAAA-MM-DD'),
      hora: str('Nueva hora HH:MM en 24 horas'),
    },
    ['visita']
  ),
  fn(
    'marcar_contactado',
    'Marca que ya se llamó o contactó al cliente de una visita.',
    { visita: VISITA },
    ['visita']
  ),
  fn('completar_visita', 'Marca una visita como realizada (ya se hizo).', { visita: VISITA }, [
    'visita',
  ]),
  fn('cancelar_visita', 'Cancela una visita (no la borra).', { visita: VISITA }, ['visita']),
];

/* ------------------------------ Utilidades ------------------------------ */
const compact = (a) => ({
  id: a.id,
  negocio: a.business_name || '',
  contacto: a.client_name || '',
  fecha: a.date,
  hora: a.time,
  estado: a.status,
  contactado: !!a.contacted,
  telefono: a.phone || '',
  direccion: a.address || '',
});
const who = (a) =>
  a.business_name && a.client_name
    ? `${a.business_name} (${a.client_name})`
    : a.business_name || a.client_name;
const opt = (v) => (v === undefined || v === null || v === '' ? undefined : v);

class ToolError extends Error {}

async function existing(id) {
  try {
    return await appointments.get(Number(id));
  } catch (e) {
    if (e instanceof appointments.NotFoundError) {
      throw new ToolError(`No existe una visita con id ${id}. Búscala primero con buscar_visitas.`);
    }
    throw e;
  }
}

/* ------------------- Resolver "a qué visita se refiere" ------------------- */
// Los modelos pequeños fallan encadenando "buscar id → modificar". Por eso las
// herramientas de cambio reciben el nombre y el servidor encuentra la visita.
const STOPWORDS = new Set([
  'visita',
  'visitas',
  'cita',
  'citas',
  'con',
  'del',
  'las',
  'los',
  'para',
  'que',
  'una',
  'uno',
  'el',
  'la',
  'de',
  'en',
  'al',
  'y',
  'a',
  'se',
  'ya',
  'hoy',
  'mañana',
  'cliente',
  'negocio',
]);
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** ¿El texto del usuario menciona alguna palabra significativa de `q`? */
function mentions(userText, q) {
  const said = norm(userText);
  const words = norm(q)
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return !words.length || words.some((w) => said.includes(w));
}

const ACTIVE = (a) => a.status === 'pendiente' || a.status === 'confirmada';

async function resolveVisit(ref) {
  if (typeof ref === 'number' || /^\s*\d+\s*$/.test(String(ref ?? ''))) return existing(ref);
  const words = norm(ref)
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  if (!words.length)
    throw new ToolError('Indica el nombre del negocio o de la persona de la visita.');

  let best = [];
  let bestScore = 0;
  for (const a of (await appointments.list()).filter(ACTIVE)) {
    const hay = norm([a.business_name, a.client_name, a.phone, a.address].join(' '));
    const score = words.filter((w) => hay.includes(w)).length;
    if (score > bestScore) [best, bestScore] = [[a], score];
    else if (score === bestScore && score > 0) best.push(a);
  }
  if (!best.length) {
    throw new ToolError(
      `No encontré visitas activas que coincidan con "${ref}". Pregunta al usuario por el nombre.`
    );
  }
  if (best.length > 1) {
    const list = best
      .slice(0, 5)
      .map((a) => `id ${a.id}: ${who(a)} el ${a.date} a las ${a.time}`)
      .join('; ');
    throw new ToolError(
      `Hay ${best.length} visitas que coinciden (${list}). Pregunta al usuario cuál es.`
    );
  }
  return best[0];
}

function checked(data, options) {
  const v = validateAppointment(data, options);
  if (!v.ok) throw new ToolError(Object.values(v.errors).join(' '));
  return v.values;
}

/* ------------------------------- Lectura -------------------------------- */
const READ = {
  async buscar_visitas(args, { userText } = {}) {
    // Guardrail: el modelo a veces arrastra un nombre de mensajes anteriores
    // como filtro. El texto solo se usa si el usuario lo dijo en ESTE mensaje.
    let q = opt(args.texto) ?? '';
    let note;
    if (q && userText !== undefined && !mentions(userText, q)) {
      note = `Se ignoró el filtro "${q}" porque el usuario no lo mencionó en este mensaje.`;
      q = '';
    }
    try {
      const rows = await appointments.list({
        from: opt(args.desde) ?? null,
        to: opt(args.hasta) ?? null,
        status: opt(args.estado) ?? null,
        q,
      });
      return {
        total: rows.length,
        visitas: rows.slice(0, 20).map(compact),
        ...(note && { nota: note }),
      };
    } catch (e) {
      if (e instanceof appointments.ValidationError) throw new ToolError(e.message);
      throw e;
    }
  },
  async buscar_cliente(args) {
    const rows = await appointments.findClients(String(args.texto ?? ''));
    return {
      total: rows.length,
      clientes: rows.slice(0, 10).map((c) => ({
        negocio: c.business_name || '',
        contacto: c.client_name || '',
        telefono: c.phone || '',
        correo: c.email || '',
      })),
    };
  },
};

/* ------------------------------ Escritura ------------------------------- */
// Cada una valida y devuelve { summary, run } sin tocar la base.
const WRITE = {
  async crear_visita(args) {
    const data = checked({
      business_name: opt(args.negocio),
      client_name: opt(args.contacto),
      phone: opt(args.telefono),
      email: opt(args.correo),
      address: opt(args.direccion),
      date: opt(args.fecha),
      time: opt(args.hora),
      notes: opt(args.notas),
    });
    return {
      summary: `Agendar visita a ${who(data)} el ${human(data.date, data.time)}`,
      run: () => appointments.create(data),
      creates: true,
    };
  },
  async reprogramar_visita(args) {
    const a = await resolveVisit(args.visita ?? args.id);
    const data = checked({ date: opt(args.fecha), time: opt(args.hora) }, { partial: true });
    if (!data.date && !data.time) throw new ToolError('Indica la nueva fecha o la nueva hora.');
    const date = data.date ?? a.date;
    const time = data.time ?? a.time;
    return {
      summary: `Reprogramar la visita a ${who(a)} del ${human(a.date, a.time)} al ${human(date, time)}`,
      run: () => appointments.update(a.id, { date, time }),
    };
  },
  async marcar_contactado(args) {
    const a = await resolveVisit(args.visita ?? args.id);
    return {
      summary: `Marcar como contactado a ${who(a)} (visita del ${human(a.date, a.time)})`,
      run: () => appointments.setContacted(a.id, true),
    };
  },
  async completar_visita(args) {
    const a = await resolveVisit(args.visita ?? args.id);
    return {
      summary: `Marcar como realizada la visita a ${who(a)} del ${human(a.date, a.time)}`,
      run: () => appointments.complete(a.id),
    };
  },
  async cancelar_visita(args) {
    const a = await resolveVisit(args.visita ?? args.id);
    return {
      summary: `Cancelar la visita a ${who(a)} del ${human(a.date, a.time)}`,
      run: () => appointments.update(a.id, { status: 'cancelada' }),
    };
  },
};

const isWrite = (name) => Object.hasOwn(WRITE, name);
const isRead = (name) => Object.hasOwn(READ, name);

module.exports = {
  definitions,
  READ,
  WRITE,
  isWrite,
  isRead,
  ToolError,
  compact,
  who,
  resolveVisit,
};
