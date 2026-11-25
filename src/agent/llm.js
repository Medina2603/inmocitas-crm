/**
 * llm.js — Cliente de chat con tool calling para dos tipos de proveedor.
 *
 *  · ollama: API nativa /api/chat (permite desactivar el "modo pensamiento"
 *    de modelos como qwen3 con think:false, que lo hace mucho más rápido).
 *  · openai: /chat/completions de cualquier API compatible con OpenAI.
 *
 * Ambos se exponen con la misma interfaz:
 *   chat({ messages, tools }) → { content, toolCalls: [{ id, name, args }], usage }
 *
 * `messages` usa un formato interno neutro:
 *   { role: 'system'|'user'|'assistant'|'tool', content, toolCalls?, toolCallId?, name? }
 */
const { agentConfig } = require('./config');

class LlmError extends Error {}

function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return { __invalid_json: String(raw) };
  }
}

async function postJson(url, body, { timeoutMs, apiKey }) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new LlmError(
      `No se pudo conectar con el modelo (${e.name === 'TimeoutError' ? 'tiempo agotado' : e.message}).`
    );
  }
  const text = await res.text();
  if (!res.ok) throw new LlmError(`El modelo respondió ${res.status}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError('El modelo devolvió una respuesta que no es JSON.');
  }
}

/* ------------------------------- Ollama -------------------------------- */
function toOllama(m) {
  if (m.role === 'assistant' && m.toolCalls?.length) {
    return {
      role: 'assistant',
      content: m.content || '',
      tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args } })),
    };
  }
  if (m.role === 'tool') return { role: 'tool', content: m.content, tool_name: m.name };
  return { role: m.role, content: m.content };
}

function ollamaClient(cfg) {
  return {
    async chat({ messages, tools }) {
      const data = await postJson(
        `${cfg.baseUrl}/api/chat`,
        {
          model: cfg.model,
          messages: messages.map(toOllama),
          tools,
          stream: false,
          think: false,
          options: { temperature: 0.1 },
        },
        cfg
      );
      const msg = data.message || {};
      return {
        content: msg.content || '',
        toolCalls: (msg.tool_calls || []).map((c, i) => ({
          id: `call_${i}`,
          name: c.function?.name,
          args: parseArgs(c.function?.arguments),
        })),
        usage: { prompt: data.prompt_eval_count || 0, completion: data.eval_count || 0 },
      };
    },
  };
}

/* ------------------------ Compatible con OpenAI ------------------------ */
function toOpenAI(m) {
  if (m.role === 'assistant' && m.toolCalls?.length) {
    return {
      role: 'assistant',
      content: m.content || null,
      tool_calls: m.toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.args) },
      })),
    };
  }
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
  return { role: m.role, content: m.content };
}

function openaiClient(cfg) {
  return {
    async chat({ messages, tools }) {
      const data = await postJson(
        `${cfg.baseUrl}/chat/completions`,
        { model: cfg.model, messages: messages.map(toOpenAI), tools, temperature: 0.1 },
        cfg
      );
      const msg = data.choices?.[0]?.message || {};
      return {
        content: msg.content || '',
        toolCalls: (msg.tool_calls || []).map((c) => ({
          id: c.id,
          name: c.function?.name,
          args: parseArgs(c.function?.arguments),
        })),
        usage: {
          prompt: data.usage?.prompt_tokens || 0,
          completion: data.usage?.completion_tokens || 0,
        },
      };
    },
  };
}

function createLlm(cfg = agentConfig()) {
  return cfg.provider === 'openai' ? openaiClient(cfg) : ollamaClient(cfg);
}

/** Verifica rápido si el proveedor responde (para mostrar el estado en la UI). */
async function ping(cfg = agentConfig()) {
  const url = cfg.provider === 'openai' ? `${cfg.baseUrl}/models` : `${cfg.baseUrl}/api/version`;
  try {
    const res = await fetch(url, {
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

module.exports = { createLlm, ping, LlmError };
