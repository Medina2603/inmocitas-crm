/**
 * dates.js — Contexto de fechas para el modelo.
 *
 * Los modelos pequeños se equivocan calculando "el viernes" o "pasado mañana".
 * En vez de pedirle que calcule, se le entrega la tabla de los próximos días
 * con su fecha exacta en formato AAAA-MM-DD (hora local del servidor, igual
 * que el resto de la app).
 */
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const pad = (n) => String(n).padStart(2, '0');

function ymd(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateContext(now = new Date(), days = 14) {
  const lines = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const tag = i === 0 ? ' (hoy)' : i === 1 ? ' (mañana)' : i === 2 ? ' (pasado mañana)' : '';
    lines.push(`- ${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}${tag}: ${ymd(d)}`);
  }
  // "el lunes" = el próximo lunes; si hoy es lunes, hoy.
  const next = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    next.push(`- "el ${DIAS[d.getDay()]}": ${ymd(d)}`);
  }
  return {
    nextWeekdays: next.join('\n'),
    tomorrow: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)),
    today: ymd(now),
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    weekday: DIAS[now.getDay()],
    table: lines.join('\n'),
  };
}

/** "2026-11-30", "15:00" → "lunes 30 de noviembre, 3:00 p. m." */
function human(date, time) {
  const [y, m, d] = String(date).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  let text = `${DIAS[dt.getDay()]} ${d} de ${MESES[m - 1]}`;
  if (time) {
    const [h, min] = String(time).split(':').map(Number);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    text += `, ${h12}:${pad(min)} ${h < 12 ? 'a. m.' : 'p. m.'}`;
  }
  return text;
}

module.exports = { dateContext, ymd, human };
