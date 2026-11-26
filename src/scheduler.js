/**
 * scheduler.js
 * ---------------------------------------------------------------------------
 * Revisa cada minuto las visitas próximas y envía por correo:
 *   · recordatorios 24 h, 2 h y 30 min antes;
 *   · alerta "llamar al cliente" (26 h antes) si aún no fue contactado.
 * Cada aviso se marca con una bandera en la fila para no repetirse.
 *
 * Para no consultar la base cada minuto (en Neon eso la mantendría despierta y
 * agotaría las horas de cómputo gratis), las visitas de los próximos días se
 * guardan en memoria. La copia se recarga cuando:
 *   · cambia una visita o un ajuste (eventos de los servicios),
 *   · cambia el día, o pasan 6 horas.
 * La base solo se toca al recargar y al marcar un aviso enviado.
 * Supone una sola instancia del servidor (uso actual).
 * ---------------------------------------------------------------------------
 */
const cron = require('node-cron');
const db = require('./db');
const mailer = require('./mailer');
const appointments = require('./services/appointments');
const settingsService = require('./services/settings');

// Minutos antes de la cita para disparar cada recordatorio
const WINDOWS = [
  { col: 'reminder_24', label: '24 horas', minutes: 24 * 60 },
  { col: 'reminder_2', label: '2 horas', minutes: 2 * 60 },
  { col: 'reminder_30', label: '30 minutos', minutes: 30 },
];
const CALL_ALERT_MINUTES = 26 * 60; // un poco antes del recordatorio de 24 h
const WINDOW_SPAN = 6; // minutos de margen de cada ventana
const RELOAD_MS = 6 * 60 * 60 * 1000;

let cache = null; // { day, loadedAt, rows, settings }
const invalidate = () => {
  cache = null;
};
appointments.events.on('changed', invalidate);
settingsService.events.on('changed', invalidate);

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function minutesUntil(a, now) {
  return (new Date(`${a.date}T${a.time}:00`).getTime() - now.getTime()) / 60000;
}

async function load(now) {
  const rows = await db.all(
    `SELECT * FROM appointments
     WHERE status IN ('pendiente','confirmada') AND date >= ? AND date <= ?`,
    [ymd(addDays(now, -1)), ymd(addDays(now, 3))]
  );
  cache = {
    day: ymd(now),
    loadedAt: now.getTime(),
    rows,
    settings: await settingsService.getAll(),
  };
}

const stats = { lastTick: null, sent: 0, reloads: 0 };

async function tick(now = new Date()) {
  stats.lastTick = now.toISOString();
  if (!cache || cache.day !== ymd(now) || now.getTime() - cache.loadedAt > RELOAD_MS) {
    await load(now);
    stats.reloads++;
  }
  const { rows, settings } = cache;
  if (settings.reminders_enabled !== '1') return;
  if (!mailer.isConfigured(settings)) return; // sin correo no hay envíos

  for (const a of rows) {
    const mins = minutesUntil(a, now);
    if (mins < -5) continue; // ya pasó

    for (const w of WINDOWS) {
      const due = mins <= w.minutes && mins > w.minutes - WINDOW_SPAN;
      if (due && !a[w.col]) {
        a[w.col] = 1; // primero en memoria: un tick simultáneo no lo repite
        await mailer.sendReminder(a, w.label);
        await appointments.markSent(a.id, w.col);
        stats.sent++;
        console.log(`  ✉ Recordatorio ${w.label}: ${a.business_name || a.client_name}`);
      }
    }

    if (!a.contacted && !a.call_alert && mins <= CALL_ALERT_MINUTES && mins > 0) {
      a.call_alert = 1;
      await mailer.sendCallAlert(a);
      await appointments.markSent(a.id, 'call_alert');
      stats.sent++;
      console.log(`  ☎ Alerta de llamada: ${a.business_name || a.client_name}`);
    }
  }
}

let running = null;
/** Evita dos revisiones a la vez (cron interno + llamada externa a /api/cron/tick). */
function safeTick() {
  if (!running) {
    running = tick()
      .catch((e) => console.warn('  ⚠ Error en recordatorios:', e.message))
      .finally(() => {
        running = null;
      });
  }
  return running;
}

function start() {
  cron.schedule('* * * * *', safeTick);
  console.log('  ✓ Programador de recordatorios activo (cada minuto).');
}

module.exports = { start, tick, safeTick, invalidate, stats };
