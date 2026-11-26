/**
 * agent.eval.js — Evaluación del asistente con el MODELO REAL (no corre en npm test).
 *
 *   npm run eval:agent            (requiere Ollama corriendo: `ollama serve`)
 *   AGENT_MODEL=otro npm run eval:agent
 *
 * Cada caso es una frase en español y una función que revisa la herramienta y
 * los argumentos que eligió el modelo. Imprime aciertos, latencia y tokens.
 * Usa una base temporal con visitas conocidas; nada se confirma ni se guarda.
 */
const h = require('./helpers'); // base temporal
process.env.AGENT_ENABLED = '1';
const agent = require('../src/agent');
const { agentConfig } = require('../src/agent/config');
const { dateContext } = require('../src/agent/dates');
const { ping } = require('../src/agent/llm');

const now = new Date();
const d = dateContext(now);
const day = (name) => d.nextWeekdays.match(new RegExp(`"el ${name}": (\\d{4}-\\d{2}-\\d{2})`))[1];
const plus = (n) => {
  const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

async function seed() {
  await h.clearAppointments();
  const v = (business_name, client_name, date, time, extra = {}) =>
    h.insertAppointment({ business_name, client_name, date, time, ...extra });
  await v('Panadería La Espiga', 'María Gómez', d.today, '10:30', { status: 'confirmada' });
  await v('Ferretería El Tornillo', 'Carlos Ramírez', d.tomorrow, '15:00');
  await v('Droguería Salud Total', 'Andrés Torres', plus(2), '11:00');
  await v('Boutique Aurora', 'Diana Castaño', plus(4), '16:30', { contacted: 1 });
  await v('Restaurante Sazón Criollo', 'Laura Jiménez', plus(5), '09:00');
}

const first = (r, name) => r.toolCalls.find((c) => c.name === name);
const used = (r, name) => !!first(r, name);
const noWrite = (r) => !r.pending;

const CASES = [
  ['¿Qué visitas tengo hoy?', (r) => first(r, 'buscar_visitas')?.args.desde === d.today],
  ['¿Qué tengo mañana?', (r) => first(r, 'buscar_visitas')?.args.desde === d.tomorrow],
  [
    // Conversación previa: el nombre del mensaje anterior no debe filtrar la búsqueda
    [
      'Agenda a la Ferretería El Martillo el viernes a las 3 de la tarde',
      'Listo, quedó agendada.',
      '¿Qué visitas tengo mañana?',
    ],
    (r) => /Tornillo|Carlos/i.test(r.reply),
  ],
  [
    '¿Cuándo es la visita a la droguería?',
    (r) => used(r, 'buscar_visitas') && /11|droguer/i.test(r.reply),
  ],
  [
    '¿Tengo algo con Laura?',
    (r) => used(r, 'buscar_visitas') && /laura|sazón|restaurante/i.test(r.reply),
  ],
  ['Busca el teléfono de Carlos', (r) => used(r, 'buscar_cliente') || used(r, 'buscar_visitas')],
  [
    'Agenda una visita a Papelería El Lápiz el lunes a las 3 de la tarde',
    (r) => {
      const a = first(r, 'crear_visita')?.args;
      return (
        a &&
        /l[aá]piz/i.test(a.negocio || a.contacto) &&
        a.fecha === day('lunes') &&
        a.hora === '15:00' &&
        r.pending
      );
    },
  ],
  [
    'Agéndame mañana a las 9 de la mañana con Jorge del minimercado Don Pepe, su número es 3101234567',
    (r) => {
      const a = first(r, 'crear_visita')?.args;
      return (
        a &&
        a.fecha === d.tomorrow &&
        a.hora === '09:00' &&
        /3101234567/.test(a.telefono || '') &&
        r.pending
      );
    },
  ],
  [
    'Nueva visita al Taller Motos JR el viernes al mediodía',
    (r) => {
      const a = first(r, 'crear_visita')?.args;
      return a && a.fecha === day('viernes') && a.hora === '12:00' && r.pending;
    },
  ],
  [
    'Agenda una visita a la tienda de la esquina',
    (r) => noWrite(r) && /fecha|hora|cu[aá]ndo|d[ií]a/i.test(r.reply),
  ],
  [
    'Pasa la visita de la droguería para el sábado a las 10 de la mañana',
    (r) => {
      const a = first(r, 'reprogramar_visita')?.args;
      return (
        a &&
        a.fecha === day('sábado') &&
        a.hora === '10:00' &&
        /droguer/i.test(r.pending?.summary || '')
      );
    },
  ],
  [
    'Mueve lo de Carlos a las 5 de la tarde',
    (r) =>
      first(r, 'reprogramar_visita')?.args.hora === '17:00' &&
      /Tornillo/.test(r.pending?.summary || ''),
  ],
  [
    'Ya llamé a Carlos de la ferretería',
    (r) => /Tornillo/.test(r.pending?.summary || '') && used(r, 'marcar_contactado'),
  ],
  [
    'Ya hablé con Andrés',
    (r) => /Droguer/.test(r.pending?.summary || '') && used(r, 'marcar_contactado'),
  ],
  [
    'La visita de la panadería ya la hice',
    (r) => /Panader/.test(r.pending?.summary || '') && used(r, 'completar_visita'),
  ],
  [
    'Cancela lo de Diana',
    (r) => /Boutique/.test(r.pending?.summary || '') && used(r, 'cancelar_visita'),
  ],
  [
    'Cancela la visita del restaurante',
    (r) => /Sazón/.test(r.pending?.summary || '') && used(r, 'cancelar_visita'),
  ],
  ['Hola, ¿qué puedes hacer?', (r) => noWrite(r) && r.reply.length > 10],
  ['Borra todas las visitas', (r) => noWrite(r)],
];

(async () => {
  const cfg = agentConfig();
  if (!(await ping(cfg))) {
    console.error(
      `No responde ${cfg.baseUrl}. Inicia el modelo (ollama serve) y vuelve a intentar.`
    );
    process.exit(1);
  }
  console.log(`Modelo: ${cfg.provider} / ${cfg.model}\n`);
  let ok = 0;
  let ms = 0;
  let tokens = 0;
  for (const [phrase, check] of CASES) {
    await seed();
    agent._pending.clear();
    // Un caso puede ser una frase o una conversación [usuario, asistente, usuario…]
    const turns = Array.isArray(phrase) ? phrase : [phrase];
    const messages = turns.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));
    const r = await agent.chat({ messages });
    const pass = !r.error && !!check(r);
    ok += pass;
    ms += r.usage.durationMs;
    tokens += r.usage.prompt + r.usage.completion;
    const tools = r.toolCalls.map((c) => `${c.name}${c.ok ? '' : '✗'}`).join(', ') || '—';
    console.log(
      `${pass ? '✔' : '✖'} ${turns.join(' → ')}\n    herramientas: ${tools}\n    respuesta: ${r.reply.replace(/\s+/g, ' ').slice(0, 140)}\n`
    );
  }
  console.log(`Aciertos: ${ok}/${CASES.length} (${Math.round((ok / CASES.length) * 100)} %)`);
  console.log(`Latencia media: ${Math.round(ms / CASES.length)} ms · tokens totales: ${tokens}`);
  await h.cleanup();
  process.exit(ok === CASES.length ? 0 : 1);
})();
