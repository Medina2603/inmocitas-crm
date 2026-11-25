/**
 * scheduler.js
 * ---------------------------------------------------------------------------
 * Revisa cada minuto las citas próximas y dispara los recordatorios por correo:
 *   · 24 horas antes
 *   · 2 horas antes
 *   · 30 minutos antes
 * Además crea una alerta "llamar al cliente" cuando la cita está cerca y el
 * cliente todavía no fue marcado como contactado.
 *
 * Cada recordatorio se marca con una bandera en la fila para no repetirse.
 * ---------------------------------------------------------------------------
 */
const cron = require('node-cron');
const db = require('./db');
const mailer = require('./mailer');

// Minutos antes de la cita para disparar cada recordatorio
const WINDOWS = [
  { col: 'reminder_24', label: '24 horas', minutes: 24 * 60 },
  { col: 'reminder_2', label: '2 horas', minutes: 2 * 60 },
  { col: 'reminder_30', label: '30 minutos', minutes: 30 },
];
const CALL_ALERT_MINUTES = 26 * 60; // avisar de "llamar" un poco antes del recordatorio de 24h

function minutesUntil(dateStr, timeStr) {
  const target = new Date(`${dateStr}T${timeStr}:00`);
  return (target.getTime() - Date.now()) / 60000;
}

async function tick() {
  const settings = mailer.getSettings();
  if (settings.reminders_enabled !== '1') return;
  if (!settings.smtp_user || !settings.smtp_pass) return; // sin SMTP no hay envíos

  const rows = db
    .prepare(
      `SELECT * FROM appointments
       WHERE status IN ('pendiente','confirmada')
       AND date >= date('now','localtime','-1 day')`
    )
    .all();

  for (const a of rows) {
    const mins = minutesUntil(a.date, a.time);
    if (mins < -5) continue; // ya pasó

    // Recordatorios por ventana
    for (const w of WINDOWS) {
      const due = mins <= w.minutes && mins > w.minutes - 6; // ventana de ~6 min
      if (due && a[w.col] === 0) {
        await mailer.sendReminder(a, w.label);
        db.prepare(`UPDATE appointments SET ${w.col} = 1 WHERE id = ?`).run(a.id);
        console.log(`  ✉ Recordatorio ${w.label} enviado a ${a.client_name}`);
      }
    }

    // Alerta "llamar al cliente" si no fue contactado
    if (
      a.contacted === 0 &&
      a.call_alert === 0 &&
      mins <= CALL_ALERT_MINUTES &&
      mins > 0
    ) {
      await mailer.sendCallAlert(a);
      db.prepare('UPDATE appointments SET call_alert = 1 WHERE id = ?').run(a.id);
      console.log(`  ☎ Alerta de llamada enviada para ${a.client_name}`);
    }
  }
}

function start() {
  // Cada minuto
  cron.schedule('* * * * *', () => {
    tick().catch((e) => console.warn('  ⚠ Error en recordatorios:', e.message));
  });
  console.log('  ✓ Programador de recordatorios activo (cada minuto).');
}

module.exports = { start, tick };
