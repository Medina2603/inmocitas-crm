/**
 * routes/agent.js — API del asistente de IA.
 *
 *   GET  /api/agent/status                 → { enabled, provider, model, reachable }
 *   POST /api/agent/chat                   → { reply, pending, toolCalls, usage }
 *   POST /api/agent/actions/:id/confirm    → ejecuta la acción pendiente
 *   POST /api/agent/actions/:id/cancel     → la descarta
 *
 * Con AGENT_ENABLED distinto de "1" todo (salvo status) responde 503.
 */
const express = require('express');
const agent = require('../agent');
const { agentConfig } = require('../agent/config');
const { ping } = require('../agent/llm');
const appointments = require('../services/appointments');

const router = express.Router();

router.get('/status', async (req, res) => {
  const cfg = agentConfig();
  res.json({
    enabled: cfg.enabled,
    provider: cfg.provider,
    model: cfg.model,
    reachable: cfg.enabled ? await ping(cfg) : false,
  });
});

router.use((req, res, next) => {
  if (!agentConfig().enabled) {
    return res.status(503).json({
      error: 'El asistente está desactivado. Actívalo con AGENT_ENABLED=1 (ver README).',
    });
  }
  next();
});

function validMessages(body) {
  const list = body?.messages;
  if (!Array.isArray(list) || !list.length || list.length > 40) return null;
  for (const m of list) {
    if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string') return null;
  }
  if (list[list.length - 1].role !== 'user' || !list[list.length - 1].content.trim()) return null;
  return list;
}

router.post('/chat', async (req, res, next) => {
  const messages = validMessages(req.body);
  if (!messages) {
    return res.status(400).json({
      error:
        'Envía { messages: [{ role: "user"|"assistant", content }] } terminando en un mensaje del usuario.',
    });
  }
  try {
    res.json(await agent.chat({ messages }));
  } catch (e) {
    next(e);
  }
});

router.post('/actions/:id/confirm', async (req, res, next) => {
  try {
    res.json(await agent.confirmAction(req.params.id));
  } catch (e) {
    if (e instanceof agent.ActionNotFound) return res.status(404).json({ error: e.message });
    if (e instanceof appointments.ValidationError) {
      return res.status(400).json({ error: e.message, errors: e.errors });
    }
    if (e instanceof appointments.NotFoundError) return res.status(404).json({ error: e.message });
    next(e);
  }
});

router.post('/actions/:id/cancel', (req, res) => {
  try {
    res.json(agent.cancelAction(req.params.id));
  } catch (e) {
    if (e instanceof agent.ActionNotFound) return res.status(404).json({ error: e.message });
    throw e;
  }
});

module.exports = router;
