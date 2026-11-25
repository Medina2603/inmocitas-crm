/**
 * config.js — Configuración del asistente desde variables de entorno.
 *
 * El asistente está APAGADO por defecto (AGENT_ENABLED distinto de "1"), así la
 * versión desplegada no necesita ningún modelo. Para usarlo en local con Ollama:
 *
 *   AGENT_ENABLED=1                  (activa el asistente)
 *   AGENT_PROVIDER=ollama            (ollama | openai; openai = cualquier API compatible)
 *   AGENT_BASE_URL=...               (por defecto http://127.0.0.1:11434 para Ollama)
 *   AGENT_MODEL=qwen3:4b-instruct-2507-q4_K_M   (modelo a usar)
 *   AGENT_API_KEY=...                (solo para proveedores compatibles con OpenAI)
 *   AGENT_TIMEOUT_MS=120000
 */
const DEFAULTS = {
  // Variante instruct: no "razona" antes de responder, mucho más rápida.
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen3:4b-instruct-2507-q4_K_M' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: '' },
};

function agentConfig(env = process.env) {
  const provider = env.AGENT_PROVIDER === 'openai' ? 'openai' : 'ollama';
  const d = DEFAULTS[provider];
  return {
    enabled: env.AGENT_ENABLED === '1',
    provider,
    baseUrl: (env.AGENT_BASE_URL || d.baseUrl).replace(/\/+$/, ''),
    model: env.AGENT_MODEL || d.model,
    apiKey: env.AGENT_API_KEY || '',
    timeoutMs: Number(env.AGENT_TIMEOUT_MS) || 120000,
  };
}

module.exports = { agentConfig };
