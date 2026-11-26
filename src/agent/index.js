/**
 * agent/index.js — Bucle del asistente con tool calling.
 *
 * Flujo de un turno:
 *   1. Se arma el contexto: instrucciones + tabla de fechas + historial reciente.
 *   2. El modelo responde texto o pide herramientas.
 *   3. Lectura → se ejecuta y el resultado vuelve al modelo (máx. MAX_STEPS rondas).
 *      Escritura → se valida y queda como acción PENDIENTE; el turno termina y la
 *      UI muestra "Confirmar / Cancelar". Nada se modifica sin ese clic.
 *   4. Se registra el turno en agent_logs (herramientas, tokens, duración).
 */
const crypto = require('crypto');
const db = require('../db');
const mailer = require('../mailer');
const tools = require('./tools');
const { dateContext } = require('./dates');
const { agentConfig } = require('./config');
const llmModule = require('./llm'); // referencia al módulo: los tests pueden simularlo

const MAX_STEPS = 5; // rondas modelo → herramientas por turno
const MAX_CALLS_PER_STEP = 4; // herramientas por ronda
const MAX_HISTORY = 12; // mensajes previos que se reenvían
const MAX_MESSAGE_CHARS = 2000;
const PENDING_TTL_MS = 15 * 60 * 1000;

/* ------------------------- Acciones pendientes ------------------------- */
const pending = new Map(); // id → { tool, summary, run, creates, expires }

function savePending(tool, prepared) {
  const now = Date.now();
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  const id = crypto.randomUUID();
  pending.set(id, { tool, ...prepared, expires: now + PENDING_TTL_MS });
  return id;
}

class ActionNotFound extends Error {
  constructor() {
    super('La acción ya no está disponible (expiró o ya se usó). Pídela de nuevo.');
  }
}

function takePending(id) {
  const p = pending.get(id);
  pending.delete(id);
  if (!p || p.expires < Date.now()) throw new ActionNotFound();
  return p;
}

/** Ejecuta una acción confirmada por el usuario. */
async function confirmAction(id) {
  const p = takePending(id);
  const appointment = await p.run();
  const notifications = p.creates ? await mailer.notifyCreated(appointment) : null;
  return {
    ok: true,
    message: `Hecho: ${p.summary.replace(/\.$/, '')}.`,
    appointment,
    notifications,
  };
}

function cancelAction(id) {
  takePending(id);
  return { ok: true, message: 'Acción cancelada. No se cambió nada.' };
}

/* ------------------------------ Prompt --------------------------------- */
function systemPrompt(now) {
  const d = dateContext(now);
  return `Eres el asistente de Visitas CRM. Ayudas a un asesor comercial que visita negocios
(tiendas, restaurantes, droguerías, etc.) para ofrecer el software de su empresa.
Respondes SIEMPRE en español de Colombia, breve y claro.

Hoy es ${d.weekday} ${d.today} y son las ${d.time}. Mañana es ${d.tomorrow}.
Cuando digan un día de la semana usa esta tabla (no calcules fechas):
${d.nextWeekdays}
Fechas de los próximos días:
${d.table}

Reglas:
- Usa SIEMPRE una herramienta para consultar o cambiar la agenda. Nunca digas que hiciste
  o harás un cambio sin llamar la herramienta. No inventes visitas, ids ni datos.
- buscar_visitas: el campo "texto" es solo para nombres, teléfonos o direcciones; para
  "hoy", "mañana" o "esta semana" usa "desde" y "hasta". No filtres por estado salvo que lo pidan.
- Para reprogramar, completar, cancelar o marcar contactado llama DIRECTAMENTE la herramienta
  con "visita" = el nombre del negocio o la persona que dijo el usuario. No necesitas buscar antes.
- Para crear una visita solo son obligatorios la fecha, la hora y el negocio o la persona.
  No pidas dirección, correo ni teléfono. Un negocio nuevo se agenda aunque no esté registrado.
- Si hay varias visitas que coinciden o falta fecha u hora, pregunta antes de actuar.
- Horas en 24 h: "3 de la tarde" = 15:00, "10 de la mañana" = 10:00, "mediodía" = 12:00.
- Los cambios quedan pendientes y el usuario los confirma con un botón.
- Al mostrar horas al usuario usa formato de 12 horas (ej. 3:00 p. m.).

Ejemplos:
- "¿Qué tengo mañana?" → buscar_visitas {desde: "${d.tomorrow}", hasta: "${d.tomorrow}"}
- "Ya llamé a Carlos de la ferretería" → marcar_contactado {visita: "Carlos ferretería"}
- "La visita de la panadería ya la hice" → completar_visita {visita: "panadería"}
- "Pasa la visita de la panadería al lunes a las 10" →
  reprogramar_visita {visita: "panadería", fecha: <fecha de "el lunes">, hora: "10:00"}
- "Mueve lo de Carlos a las 5 de la tarde" → reprogramar_visita {visita: "Carlos", hora: "17:00"}
  (si solo cambia la hora, no envíes fecha)
- "Cancela lo de Diana" → cancelar_visita {visita: "Diana"}
- "Agenda una visita a la tienda Rosita" (sin día ni hora) → pregunta qué día y a qué hora.`;
}

function sanitizeHistory(messages) {
  return messages.slice(-MAX_HISTORY).map((m) => ({
    role: m.role,
    content: String(m.content).slice(0, MAX_MESSAGE_CHARS),
  }));
}

/**
 * Quita el razonamiento que algunos modelos "pensantes" mezclan en la respuesta:
 * bloques <think>…</think> o texto previo a un </think> sin apertura.
 */
function clean(text) {
  let s = String(text || '');
  const close = s.lastIndexOf('</think>');
  if (close !== -1) s = s.slice(close + '</think>'.length);
  return s.replace(/<think>[\s\S]*$/g, '').trim();
}

/* ------------------------------ Turno ---------------------------------- */
async function chat({ messages, llm, config = agentConfig(), now = new Date() }) {
  const client = llm || llmModule.createLlm(config);
  const started = Date.now();
  const history = [{ role: 'system', content: systemPrompt(now) }, ...sanitizeHistory(messages)];
  const calls = [];
  const usage = { prompt: 0, completion: 0 };
  let reply = '';
  let pendingAction = null;
  let error = '';

  try {
    for (let step = 0; step < MAX_STEPS && !reply && !pendingAction; step++) {
      const res = await client.chat({ messages: history, tools: tools.definitions });
      usage.prompt += res.usage?.prompt || 0;
      usage.completion += res.usage?.completion || 0;

      const toolCalls = (res.toolCalls || []).slice(0, MAX_CALLS_PER_STEP);
      if (!toolCalls.length) {
        reply = clean(res.content) || 'No tengo una respuesta para eso. ¿Puedes reformularlo?';
        break;
      }

      history.push({ role: 'assistant', content: res.content || '', toolCalls });
      for (const call of toolCalls) {
        const result = await runTool(call, {
          hasPending: !!pendingAction,
          userText: lastUserText(messages),
        });
        calls.push(result.log);
        if (result.pending) pendingAction = result.pending;
        history.push({
          role: 'tool',
          name: call.name,
          toolCallId: call.id,
          content: JSON.stringify(result.output),
        });
      }
    }
    if (pendingAction) {
      reply = `${pendingAction.summary.replace(/\.$/, '')}. ¿Lo confirmas?`;
    } else if (!reply) {
      reply = 'No pude terminar la solicitud. Intenta con una instrucción más concreta.';
    }
  } catch (e) {
    error = e.message;
    reply = `No pude hablar con el modelo: ${e.message}`;
  }

  const durationMs = Date.now() - started;
  // El registro no debe impedir responder si la base falla
  await logTurn({ config, messages, reply, calls, pendingAction, usage, durationMs, error }).catch(
    (e) => console.warn('  ⚠ No se pudo registrar el turno del asistente:', e.message)
  );
  return {
    reply,
    pending: pendingAction,
    toolCalls: calls,
    usage: { ...usage, durationMs },
    error: error || undefined,
  };
}

const lastUserText = (messages) =>
  String([...messages].reverse().find((m) => m.role === 'user')?.content || '');

/**
 * Guardrail: los modelos pequeños a veces INVENTAN fecha u hora. Para crear o
 * reprogramar, el mensaje del usuario debe mencionar algún día u hora.
 */
const TIME_CUE =
  /\d|hoy|mañana|manana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|mediod[ií]a|medianoche|tarde|noche|semana|mes|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre/i;
const NEEDS_TIME_CUE = new Set(['crear_visita', 'reprogramar_visita']);

async function runTool(call, { hasPending, userText = '' }) {
  const { name, args = {} } = call;
  try {
    if (args.__invalid_json !== undefined)
      throw new tools.ToolError('Argumentos inválidos (JSON mal formado).');
    if (tools.isRead(name)) {
      const output = await tools.READ[name](args, { userText });
      return { output, log: { name, args, ok: true } };
    }
    if (tools.isWrite(name)) {
      if (hasPending) {
        throw new tools.ToolError(
          'Solo se puede preparar una acción por vez. Pide confirmar la primera.'
        );
      }
      if (NEEDS_TIME_CUE.has(name) && !TIME_CUE.test(userText)) {
        throw new tools.ToolError(
          'El usuario no dijo fecha ni hora. No las inventes: pregúntale qué día y a qué hora.'
        );
      }
      const prepared = await tools.WRITE[name](args);
      const id = savePending(name, prepared);
      return {
        output: { estado: 'pendiente_de_confirmacion', resumen: prepared.summary },
        pending: { id, tool: name, summary: prepared.summary },
        log: { name, args, ok: true, pending: true },
      };
    }
    throw new tools.ToolError(`La herramienta "${name}" no existe.`);
  } catch (e) {
    if (!(e instanceof tools.ToolError)) throw e;
    return { output: { error: e.message }, log: { name, args, ok: false, error: e.message } };
  }
}

async function logTurn({
  config,
  messages,
  reply,
  calls,
  pendingAction,
  usage,
  durationMs,
  error,
}) {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  await db.run(
    `INSERT INTO agent_logs
      (created_at, provider, model, user_message, reply, tool_calls, pending_action,
       prompt_tokens, completion_tokens, duration_ms, error)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      db.nowLocal(),
      config.provider,
      config.model,
      last ? String(last.content).slice(0, MAX_MESSAGE_CHARS) : '',
      reply,
      JSON.stringify(calls),
      pendingAction ? pendingAction.summary : '',
      usage.prompt,
      usage.completion,
      durationMs,
      error,
    ]
  );
}

module.exports = {
  chat,
  confirmAction,
  cancelAction,
  ActionNotFound,
  systemPrompt,
  clean,
  MAX_STEPS,
  _pending: pending,
};
