/**
 * mailer.js
 * ---------------------------------------------------------------------------
 * Envío de correos con Nodemailer usando Gmail SMTP.
 * La configuración (usuario, contraseña de aplicación, correo del negocio)
 * se guarda localmente en la tabla `settings` y se lee en cada envío, de modo
 * que el usuario puede cambiarla desde la pantalla de Configuración.
 * ---------------------------------------------------------------------------
 */
const nodemailer = require('nodemailer');
const settingsService = require('./services/settings');

const APP_NAME = 'Visitas CRM';

/** Escapa texto del usuario antes de insertarlo en el HTML de un correo. */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const getSettings = () => settingsService.getAll();

/**
 * Proveedor de correo:
 *  · smtp  (por defecto): Gmail con contraseña de aplicación (ajustes en la app).
 *  · brevo (MAIL_PROVIDER=brevo): API HTTPS de Brevo con BREVO_API_KEY. Sirve en
 *    hostings que bloquean SMTP (p. ej. Render gratis). Remitente: MAIL_FROM o
 *    el correo del negocio (debe estar verificado en Brevo).
 */
const provider = () => (process.env.MAIL_PROVIDER === 'brevo' ? 'brevo' : 'smtp');

/** ¿Hay con qué enviar? */
function isConfigured(settings) {
  if (provider() === 'brevo') {
    return !!(process.env.BREVO_API_KEY && (process.env.MAIL_FROM || settings.advisor_email));
  }
  return !!(settings.smtp_user && settings.smtp_pass);
}

/** Crea un transporter de Gmail con las credenciales guardadas. */
function buildTransport(settings) {
  if (!settings.smtp_user || !settings.smtp_pass) {
    throw new Error(
      'SMTP no configurado. Ve a Configuración y agrega el correo Gmail y la contraseña de aplicación.'
    );
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: settings.smtp_user, pass: settings.smtp_pass },
  });
}

async function sendViaBrevo({ settings, to, subject, html, text, attachments }) {
  const from = process.env.MAIL_FROM || settings.advisor_email;
  if (!process.env.BREVO_API_KEY || !from) {
    throw new Error('Correo no configurado: faltan BREVO_API_KEY y el remitente (MAIL_FROM).');
  }
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: APP_NAME, email: from },
      to: [{ email: to }],
      ...(settings.advisor_email && { replyTo: { email: settings.advisor_email } }),
      subject,
      htmlContent: html,
      textContent: text,
      ...(attachments?.length && {
        attachment: attachments.map((a) => ({
          name: a.filename,
          content: Buffer.from(a.content).toString('base64'),
        })),
      }),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/**
 * Envío genérico. Devuelve { ok, message }. Nunca lanza: tolera fallos.
 * `icalEvent` (opcional) usa el soporte nativo de Nodemailer para adjuntar
 * un evento .ics (Gmail lo muestra como tarjeta "Añadir al calendario").
 * `attachments` (opcional) adjunta el .ics como archivo normal en vez de
 * usar `icalEvent`: Gmail trata los `icalEvent` con METHOD:REQUEST enviados
 * desde una cuenta personal (no desde Calendar real) como posible invitación
 * spam y los manda a la carpeta de Spam del destinatario con frecuencia.
 * Como archivo adjunto normal se entrega con normalidad y igual se puede
 * abrir para agregarlo al calendario.
 */
/** Versión de texto plano derivada del HTML (reduce el puntaje de spam de correos solo-HTML). */
function htmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function sendMail({ to, subject, html, icalEvent, attachments }) {
  try {
    const s = await getSettings();
    if (provider() === 'brevo') {
      await sendViaBrevo({ settings: s, to, subject, html, text: htmlToText(html), attachments });
      return { ok: true, message: 'Correo enviado.' };
    }
    const transporter = buildTransport(s);
    const mailOptions = {
      from: `"${APP_NAME}" <${s.smtp_user}>`,
      to,
      subject,
      html,
      text: htmlToText(html),
    };
    if (icalEvent) mailOptions.icalEvent = icalEvent;
    if (attachments) mailOptions.attachments = attachments;
    await transporter.sendMail(mailOptions);
    return { ok: true, message: 'Correo enviado.' };
  } catch (err) {
    console.warn('  ⚠ No se pudo enviar correo:', err.message);
    return { ok: false, message: err.message };
  }
}

/* ------------------------------ EVENTO .ICS ------------------------------- */
const pad2 = (n) => String(n).padStart(2, '0');

/** Escapa texto para valores de propiedades .ics (RFC 5545 §3.3.11). */
function icsEscape(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Pliega líneas largas a 75 octetos con continuación indentada (RFC 5545 §3.1). */
function foldLine(line) {
  if (line.length <= 75) return line;
  let out = line.slice(0, 75);
  let rest = line.slice(75);
  while (rest.length > 0) {
    out += '\r\n ' + rest.slice(0, 74);
    rest = rest.slice(74);
  }
  return out;
}

/** Suma minutos a una fecha/hora local 'YYYY-MM-DD' + 'HH:MM' sin depender del TZ del servidor. */
function addMinutesToLocal(dateStr, timeStr, minutesToAdd) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [h, mi] = timeStr.split(':').map(Number);
  const base = new Date(Date.UTC(y, mo - 1, d, h, mi));
  base.setUTCMinutes(base.getUTCMinutes() + minutesToAdd);
  return {
    y: base.getUTCFullYear(),
    mo: base.getUTCMonth() + 1,
    d: base.getUTCDate(),
    h: base.getUTCHours(),
    mi: base.getUTCMinutes(),
  };
}

function fmtLocal(parts) {
  return `${parts.y}${pad2(parts.mo)}${pad2(parts.d)}T${pad2(parts.h)}${pad2(parts.mi)}00`;
}

function fmtUTC(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(
    date.getUTCHours()
  )}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
}

/**
 * Arma un evento iCalendar (RFC 5545) para la cita, en hora local de
 * America/Bogota (UTC-5 fijo, sin horario de verano). Duración por defecto: 1h.
 */
function buildICS(appointment, settings) {
  const advisorName = settings.advisor_name || 'Asesor comercial';
  const advisorEmail = settings.advisor_email || settings.smtp_user || '';

  const startStr = fmtLocal(addMinutesToLocal(appointment.date, appointment.time, 0));
  const endStr = fmtLocal(addMinutesToLocal(appointment.date, appointment.time, 60));
  const dtstamp = fmtUTC(new Date());
  const uid = `${appointment.id}@inmocitas`;

  const descriptionLines = [];
  if (appointment.notes) descriptionLines.push(appointment.notes);
  if (appointment.phone) descriptionLines.push(`Teléfono del contacto: ${appointment.phone}`);
  descriptionLines.push(`Asesor: ${advisorName}`);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${APP_NAME}//ES`,
    'METHOD:REQUEST',
    'CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE',
    'TZID:America/Bogota',
    'BEGIN:STANDARD',
    'DTSTART:19930101T000000',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0500',
    'TZNAME:-05',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;TZID=America/Bogota:${startStr}`,
    `DTEND;TZID=America/Bogota:${endStr}`,
    `SUMMARY:${icsEscape(`Visita comercial — ${appointment.business_name || appointment.client_name}`)}`,
    `LOCATION:${icsEscape(appointment.address)}`,
    `DESCRIPTION:${icsEscape(descriptionLines.join('\n'))}`,
    `ORGANIZER;CN=${icsEscape(advisorName)}:mailto:${advisorEmail}`,
  ];
  if (appointment.email) {
    lines.push(
      `ATTENDEE;CN=${icsEscape(appointment.client_name)};ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${appointment.email}`
    );
  }
  lines.push('STATUS:CONFIRMED', 'SEQUENCE:0', 'END:VEVENT', 'END:VCALENDAR');

  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/* --------------------------- FECHAS EN ESPAÑOL ---------------------------- */
/** 'YYYY-MM-DD' -> "jueves, 2 de julio de 2026" (sin depender del TZ del servidor). */
function formatFechaLarga(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** 'HH:MM' (24h) -> "10:30 a. m." */
function formatHora12(timeStr) {
  const [h, mi] = timeStr.split(':').map(Number);
  const date = new Date(Date.UTC(2000, 0, 1, h, mi));
  return new Intl.DateTimeFormat('es-CO', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }).format(date);
}

/* ----------------------------- PLANTILLAS -------------------------------- */
const brand = '#1c2b4a';

function wrap(title, bodyHtml) {
  return `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;
              border:1px solid #eaecf2;border-radius:14px;overflow:hidden">
    <div style="background:${brand};padding:20px 28px;color:#fff">
      <div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;opacity:.7">${APP_NAME}</div>
      <div style="font-size:20px;font-weight:700;margin-top:2px">${title}</div>
    </div>
    <div style="padding:24px 28px;color:#2b303b;font-size:15px;line-height:1.6">${bodyHtml}</div>
    <div style="padding:14px 28px;background:#f7f8fb;color:#9aa1b1;font-size:12px">
      Mensaje automático de tu agenda de visitas comerciales.
    </div>
  </div>`;
}

const row = (label, val) =>
  `<tr><td style="padding:6px 0;color:#8b93a7;width:130px">${label}</td>
       <td style="padding:6px 0;font-weight:600">${val ? escapeHtml(val) : '—'}</td></tr>`;

/** Nombre para asuntos y textos: "Negocio (Contacto)" o solo el contacto. */
const who = (a) => (a.business_name ? `${a.business_name} (${a.client_name})` : a.client_name);

function appointmentTable(a) {
  return `<table style="width:100%;border-collapse:collapse;margin-top:8px">
    ${row('Negocio', a.business_name)}
    ${row('Contacto', a.client_name)}
    ${row('Teléfono', a.phone)}
    ${row('Correo', a.email)}
    ${row('Dirección', a.address)}
    ${row('Fecha', a.date)}
    ${row('Hora', a.time)}
    ${row('Estado', a.status)}
    ${a.notes ? row('Notas', a.notes) : ''}
  </table>`;
}

/* ------------------------- CORREOS ESPECÍFICOS --------------------------- */
async function notifyNewAppointment(a) {
  const s = await getSettings();
  const to = s.advisor_email || s.smtp_user;
  if (!to) return Promise.resolve({ ok: false, message: 'Sin correo del negocio configurado.' });
  const ics = buildICS(a, s);
  return sendMail({
    to,
    subject: `Nueva visita: ${who(a)} — ${a.date} ${a.time}`,
    html: wrap(
      'Nueva visita agendada',
      `<p>Se registró una nueva visita en tu agenda:</p>${appointmentTable(a)}`
    ),
    // Adjunto normal (no icalEvent/METHOD:REQUEST): igual que en sendClientConfirmation,
    // evita que Gmail clasifique el auto-envío como invitación sospechosa y lo mande a Spam.
    attachments: [
      {
        filename: 'visita.ics',
        content: ics,
        contentType: 'text/calendar; charset=utf-8; method=REQUEST',
      },
    ],
  });
}

/**
 * Correo de confirmación al cliente, con el mismo evento .ics adjunto.
 * Si la cita no tiene correo de cliente, no envía y devuelve { ok:false, skipped:true }.
 * Nunca lanza: sendMail ya tolera fallos de SMTP internamente.
 */
async function sendClientConfirmation(appointment, settings) {
  if (!appointment.email) {
    return Promise.resolve({
      ok: false,
      skipped: true,
      message: 'El cliente no tiene correo registrado.',
    });
  }
  const s = settings || (await getSettings());
  const advisorName = s.advisor_name || 'Asesor comercial';
  const advisorPhone = s.advisor_phone || '';
  const fechaLarga = formatFechaLarga(appointment.date);
  const horaFmt = formatHora12(appointment.time);
  const ics = buildICS(appointment, s);

  const bodyHtml = `
    <p>Hola <b>${escapeHtml(appointment.client_name)}</b>,</p>
    <p>Confirmamos nuestra visita${
      appointment.business_name ? ` a <b>${escapeHtml(appointment.business_name)}</b>` : ''
    }. Estos son los detalles:</p>
    <table style="width:100%;border-collapse:collapse;margin-top:8px">
      ${row('Fecha', fechaLarga)}
      ${row('Hora', horaFmt)}
      ${row('Dirección', appointment.address)}
      ${row('Asesor', advisorName)}
      ${row('Teléfono del asesor', advisorPhone)}
    </table>
    <p style="margin-top:14px">Si necesitas cambiar la fecha o tienes alguna duda antes de la
    visita, respóndenos a este correo.</p>`;

  return sendMail({
    to: appointment.email,
    subject: `Confirmación de visita — ${fechaLarga} a las ${horaFmt}`,
    html: wrap('Visita confirmada', bodyHtml),
    // Adjunto normal (no icalEvent): evita que Gmail lo clasifique como
    // invitación de calendario y lo mande a Spam del cliente.
    attachments: [
      {
        filename: 'visita.ics',
        content: ics,
        contentType: 'text/calendar; charset=utf-8; method=REQUEST',
      },
    ],
  });
}

async function sendReminder(a, label) {
  const s = await getSettings();
  const to = s.advisor_email || s.smtp_user;
  if (!to) return Promise.resolve({ ok: false });
  return sendMail({
    to,
    subject: `Recordatorio (${label}): ${who(a)} — ${a.time}`,
    html: wrap(
      `Recordatorio · ${label}`,
      `<p>Tienes una visita próxima:</p>${appointmentTable(a)}`
    ),
  });
}

async function sendCallAlert(a) {
  const s = await getSettings();
  const to = s.advisor_email || s.smtp_user;
  if (!to) return Promise.resolve({ ok: false });
  return sendMail({
    to,
    subject: `Pendiente: llamar a ${who(a)}`,
    html: wrap(
      'Pendiente: llamar al cliente',
      `<p>La visita a <b>${escapeHtml(who(a))}</b> está próxima y aún no marcaste el contacto como realizado.</p>
       ${appointmentTable(a)}
       <p style="margin-top:14px">Llama para confirmar la visita antes de ir.</p>`
    ),
  });
}

/**
 * Avisos al crear una visita (desde la UI o desde el asistente): correo al
 * negocio y confirmación al cliente, según la configuración. Nunca lanza.
 */
async function notifyCreated(appointment) {
  const settings = await getSettings();
  if (settings.notify_on_create !== '1') {
    return {
      mail: { ok: false, message: 'Notificación desactivada.' },
      clientMail: { ok: false, skipped: true, message: 'Notificación desactivada.' },
    };
  }
  if (!isConfigured(settings)) {
    return {
      mail: { ok: false, message: 'Correo no configurado.' },
      clientMail: { ok: false, message: 'Correo no configurado.' },
    };
  }
  const [mail, clientMail] = await Promise.all([
    module.exports.notifyNewAppointment(appointment),
    module.exports.sendClientConfirmation(appointment, settings),
  ]);
  return { mail, clientMail };
}

async function verify() {
  const s = await getSettings();
  const transporter = buildTransport(s);
  await transporter.verify();
  return true;
}

module.exports = {
  provider,
  isConfigured,
  sendMail,
  notifyNewAppointment,
  notifyCreated,
  sendClientConfirmation,
  sendReminder,
  sendCallAlert,
  buildICS,
  escapeHtml,
  verify,
  getSettings,
};
