/**
 * Asistente de IA con un modelo SIMULADO: ningún test llama a Ollama ni a una API.
 * El "modelo" es una lista de respuestas guionadas (scriptedLlm).
 */
const h = require('./helpers'); // primero: base temporal
const { test, describe, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const agent = require('../src/agent');
const llm = require('../src/agent/llm');
const mailer = require('../src/mailer');
const tools = require('../src/agent/tools');
const { dateContext, human } = require('../src/agent/dates');

/** Modelo falso: devuelve las respuestas en orden y guarda lo que recibió. */
function scriptedLlm(steps) {
  const calls = [];
  return {
    calls,
    async chat(input) {
      calls.push(input);
      const step = steps[Math.min(calls.length - 1, steps.length - 1)];
      if (step instanceof Error) throw step;
      return { content: '', toolCalls: [], usage: { prompt: 10, completion: 5 }, ...step };
    },
  };
}
const toolCall = (name, args) => ({ toolCalls: [{ id: 'c1', name, args }] });
const ask = (content, model) => agent.chat({ messages: [{ role: 'user', content }], llm: model });
const count = async () =>
  (await h.get('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM appointments')).n;

before(() => h.setSetting('notify_on_create', '0'));
after(() => h.cleanup());
beforeEach(async () => {
  await h.clearAppointments();
  agent._pending.clear();
});
afterEach(async () => {
  delete process.env.AGENT_ENABLED;
  mock.restoreAll();
});

describe('fechas para el modelo', () => {
  test('tabla de días desde un miércoles', async () => {
    const d = dateContext(new Date(2026, 10, 25, 9, 30)); // miércoles 25 nov 2026
    assert.equal(d.today, '2026-11-25');
    assert.equal(d.tomorrow, '2026-11-26');
    assert.match(d.nextWeekdays, /"el lunes": 2026-11-30/);
    assert.match(d.nextWeekdays, /"el miércoles": 2026-11-25/);
  });
  test('formato legible en 12 horas', async () => {
    assert.equal(human('2026-11-30', '15:00'), 'lunes 30 de noviembre, 3:00 p. m.');
    assert.equal(human('2026-11-30', '00:15'), 'lunes 30 de noviembre, 12:15 a. m.');
  });
});

describe('turno del agente', () => {
  test('herramienta de lectura y respuesta final', async () => {
    await h.insertAppointment({ business_name: 'Panadería La Espiga', date: '2030-01-15' });
    const model = scriptedLlm([
      toolCall('buscar_visitas', { desde: '2030-01-15', hasta: '2030-01-15' }),
      { content: 'Tienes 1 visita: Panadería La Espiga.' },
    ]);
    const r = await ask('¿Qué tengo el 15?', model);
    assert.equal(r.reply, 'Tienes 1 visita: Panadería La Espiga.');
    assert.equal(r.pending, null);
    // el resultado de la herramienta volvió al modelo
    const toolMsg = model.calls[1].messages.at(-1);
    assert.equal(toolMsg.role, 'tool');
    assert.match(toolMsg.content, /Panadería La Espiga/);
    // quedó registrado en agent_logs
    const log = await h.get('SELECT * FROM agent_logs ORDER BY id DESC');
    assert.equal(log.user_message, '¿Qué tengo el 15?');
    assert.equal(JSON.parse(log.tool_calls)[0].name, 'buscar_visitas');
    assert.equal(log.prompt_tokens, 20);
  });

  test('crear_visita queda pendiente y no toca la base', async () => {
    const r = await ask(
      'Agenda la ferretería el 1 de febrero a las 3',
      scriptedLlm([
        toolCall('crear_visita', {
          negocio: 'Ferretería El Martillo',
          fecha: '2030-02-01',
          hora: '15:00',
        }),
      ])
    );
    assert.equal(await count(), 0);
    assert.ok(r.pending.id);
    assert.match(
      r.reply,
      /Ferretería El Martillo.*viernes 1 de febrero, 3:00 p\. m\..*¿Lo confirmas\?/
    );
  });

  test('argumentos inválidos vuelven al modelo como error y no se prepara nada', async () => {
    const model = scriptedLlm([
      toolCall('crear_visita', { negocio: 'X', fecha: '2030-02-31', hora: '15:00' }),
      { content: 'Esa fecha no existe, ¿cuál quieres?' },
    ]);
    const r = await ask('Agenda X el 31 de febrero', model);
    assert.equal(r.pending, null);
    assert.equal(r.toolCalls[0].ok, false);
    assert.match(model.calls[1].messages.at(-1).content, /calendario/);
  });

  test('solo una acción pendiente por turno', async () => {
    const r = await ask(
      'Agenda dos el 1 de febrero',
      scriptedLlm([
        {
          toolCalls: [
            {
              id: 'a',
              name: 'crear_visita',
              args: { negocio: 'A', fecha: '2030-02-01', hora: '09:00' },
            },
            {
              id: 'b',
              name: 'crear_visita',
              args: { negocio: 'B', fecha: '2030-02-01', hora: '10:00' },
            },
          ],
        },
      ])
    );
    assert.equal(agent._pending.size, 1);
    assert.equal(r.toolCalls[1].ok, false);
  });

  test('límite de rondas por turno', async () => {
    const model = scriptedLlm([toolCall('buscar_visitas', {})]); // nunca responde texto
    const r = await ask('bucle', model);
    assert.equal(model.calls.length, agent.MAX_STEPS);
    assert.match(r.reply, /No pude terminar/);
  });

  test('herramienta inexistente', async () => {
    const r = await ask('x', scriptedLlm([toolCall('borrar_todo', {}), { content: 'ok' }]));
    assert.equal(r.toolCalls[0].ok, false);
    assert.match(r.toolCalls[0].error, /no existe/);
  });

  test('si el modelo falla, responde con el error y lo registra', async () => {
    const r = await ask('hola', scriptedLlm([new llm.LlmError('sin conexión')]));
    assert.match(r.reply, /sin conexión/);
    const log = await h.get('SELECT error FROM agent_logs ORDER BY id DESC');
    assert.equal(log.error, 'sin conexión');
  });

  test('clean quita el razonamiento de modelos pensantes', async () => {
    assert.equal(agent.clean('<think>pienso</think>\n\nHola'), 'Hola');
    assert.equal(agent.clean('razono sin abrir</think>Listo'), 'Listo');
  });
});

describe('resolver a qué visita se refiere', () => {
  test('por nombre, sin tildes ni mayúsculas', async () => {
    const a = await h.insertAppointment({
      business_name: 'Droguería Salud Total',
      client_name: 'Andrés',
    });
    await h.insertAppointment({ business_name: 'Panadería', client_name: 'Laura' });
    assert.equal((await tools.resolveVisit('la drogueria')).id, a.id);
    assert.equal((await tools.resolveVisit('andres')).id, a.id);
    assert.equal((await tools.resolveVisit(String(a.id))).id, a.id);
  });
  test('ambigua → pide aclarar con los candidatos', async () => {
    await h.insertAppointment({ business_name: 'Ferretería Norte' });
    await h.insertAppointment({ business_name: 'Ferretería Sur' });
    await assert.rejects(() => tools.resolveVisit('ferretería'), /Hay 2 visitas.*Norte.*Sur/);
    assert.ok(await tools.resolveVisit('ferretería sur'));
  });
  test('ignora visitas completadas o canceladas', async () => {
    await h.insertAppointment({ business_name: 'Boutique', status: 'cancelada' });
    await assert.rejects(() => tools.resolveVisit('boutique'), /No encontré/);
  });
});

describe('API /api/agent', () => {
  test('desactivado por defecto: status y 503', async () => {
    const s = await request(app).get('/api/agent/status').expect(200);
    assert.equal(s.body.enabled, false);
    await request(app)
      .post('/api/agent/chat')
      .send({ messages: [{ role: 'user', content: 'hola' }] })
      .expect(503);
  });

  test('chat → confirmar crea la visita, avisa por correo y no se puede repetir', async () => {
    process.env.AGENT_ENABLED = '1';
    mock.method(llm, 'createLlm', () =>
      scriptedLlm([
        toolCall('crear_visita', {
          negocio: 'Tienda Nueva',
          contacto: 'Ana',
          fecha: '2030-03-10',
          hora: '9:00',
        }),
      ])
    );
    const notify = mock.method(mailer, 'notifyCreated', async () => ({ mail: { ok: false } }));
    const r = await request(app)
      .post('/api/agent/chat')
      .send({ messages: [{ role: 'user', content: 'Agenda Tienda Nueva el 10 de marzo a las 9' }] })
      .expect(200);
    assert.equal(await count(), 0);

    const ok = await request(app)
      .post(`/api/agent/actions/${r.body.pending.id}/confirm`)
      .expect(200);
    assert.equal(ok.body.appointment.business_name, 'Tienda Nueva');
    assert.equal(ok.body.appointment.time, '09:00');
    assert.equal(await count(), 1);
    assert.equal(notify.mock.callCount(), 1);
    await request(app).post(`/api/agent/actions/${r.body.pending.id}/confirm`).expect(404);
  });

  test('reprogramar confirmado reinicia los avisos; cancelar no cambia nada', async () => {
    process.env.AGENT_ENABLED = '1';
    const a = await h.insertAppointment({
      business_name: 'Droguería',
      date: '2030-01-15',
      time: '11:00',
    });
    await h.run('UPDATE appointments SET reminder_24=1, call_alert=1 WHERE id=?', [a.id]);
    const step = toolCall('reprogramar_visita', {
      visita: 'droguería',
      fecha: '2030-01-20',
      hora: '10:00',
    });

    mock.method(llm, 'createLlm', () => scriptedLlm([step]));
    let r = await request(app)
      .post('/api/agent/chat')
      .send({ messages: [{ role: 'user', content: 'pásala al 20 a las 10' }] });
    await request(app).post(`/api/agent/actions/${r.body.pending.id}/cancel`).expect(200);
    assert.equal(
      (await h.get('SELECT date FROM appointments WHERE id=?', [a.id])).date,
      '2030-01-15'
    );

    r = await request(app)
      .post('/api/agent/chat')
      .send({ messages: [{ role: 'user', content: 'pásala al 20 a las 10' }] });
    await request(app).post(`/api/agent/actions/${r.body.pending.id}/confirm`).expect(200);
    const row = await h.get('SELECT * FROM appointments WHERE id=?', [a.id]);
    assert.deepEqual(
      [row.date, row.time, row.reminder_24, row.call_alert],
      ['2030-01-20', '10:00', 0, 0]
    );
  });

  test('valida el formato de los mensajes', async () => {
    process.env.AGENT_ENABLED = '1';
    for (const body of [
      {},
      { messages: [] },
      { messages: [{ role: 'system', content: 'x' }] },
      { messages: [{ role: 'assistant', content: 'x' }] },
    ]) {
      await request(app).post('/api/agent/chat').send(body).expect(400);
    }
  });
});

describe('guardrail de fecha inventada', () => {
  test('sin día ni hora en el mensaje, crear_visita no se prepara', async () => {
    const model = scriptedLlm([
      toolCall('crear_visita', { negocio: 'Tienda', fecha: '2030-02-01', hora: '10:00' }),
      { content: '¿Qué día y a qué hora?' },
    ]);
    const r = await ask('Agenda una visita a la tienda de la esquina', model);
    assert.equal(r.pending, null);
    assert.match(r.toolCalls[0].error, /no dijo fecha ni hora/);
    assert.equal(r.reply, '¿Qué día y a qué hora?');
  });
  test('con día en el mensaje sí se prepara', async () => {
    const r = await ask(
      'Agenda la tienda el viernes a las 10',
      scriptedLlm([
        toolCall('crear_visita', { negocio: 'Tienda', fecha: '2030-02-01', hora: '10:00' }),
      ])
    );
    assert.ok(r.pending);
    assert.doesNotMatch(r.reply, /\.\./);
  });
});

describe('guardrail de filtro arrastrado', () => {
  test('buscar_visitas ignora un texto que el usuario no dijo en este mensaje', async () => {
    await h.insertAppointment({ business_name: 'Restaurante Sazón', date: '2030-01-16' });
    const model = scriptedLlm([
      toolCall('buscar_visitas', {
        texto: 'Ferretería El Martillo',
        desde: '2030-01-16',
        hasta: '2030-01-16',
      }),
      { content: 'Mañana tienes Restaurante Sazón.' },
    ]);
    const r = await agent.chat({
      messages: [
        { role: 'user', content: 'Agenda la Ferretería El Martillo el viernes a las 3' },
        { role: 'assistant', content: 'Listo.' },
        { role: 'user', content: '¿Qué visitas tengo mañana?' },
      ],
      llm: model,
    });
    const out = JSON.parse(model.calls[1].messages.at(-1).content);
    assert.equal(out.total, 1);
    assert.match(out.nota, /Se ignoró el filtro/);
    assert.equal(r.reply, 'Mañana tienes Restaurante Sazón.');
  });
  test('si el usuario sí lo dijo, el filtro se aplica', async () => {
    await h.insertAppointment({ business_name: 'Restaurante Sazón', date: '2030-01-16' });
    const model = scriptedLlm([
      toolCall('buscar_visitas', { texto: 'ferretería' }),
      { content: 'No.' },
    ]);
    await ask('¿Tengo algo con la ferretería?', model);
    assert.equal(JSON.parse(model.calls[1].messages.at(-1).content).total, 0);
  });
});
