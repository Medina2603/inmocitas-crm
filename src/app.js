/**
 * app.js — Aplicación Express (sin listen).
 * Separada de server.js para poder probarla con supertest sin abrir un puerto,
 * sin iniciar el scheduler y sin abrir el navegador.
 */
const express = require('express');
const path = require('path');

const db = require('./db'); // prepara la base al cargar (db.ready)

const auth = require('./auth');

const app = express();
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Detrás de un proxy (hosting) para saber la IP real y si la conexión es HTTPS
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(express.json({ limit: '10mb' }));
// Los archivos estáticos no tienen datos: los datos solo salen por /api (protegida)
app.use(express.static(PUBLIC_DIR));

// La API espera a que la base esté lista (esquema y migraciones)
app.use('/api', (req, res, next) => db.ready.then(() => next(), next));

// Autenticación (solo si AUTH_PASSWORD está definida)
app.use('/api/auth', auth.router(express));
// Cron externo: protegido con su propia clave (CRON_SECRET), no con la sesión
app.use('/api/cron', require('./routes/cron'));
app.use('/api', auth.requireAuth);

// API
app.use('/api/appointments', require('./routes/appointments'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/agent', require('./routes/agent'));

// Salud
app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

// JSON malformado o demasiado grande → respuesta JSON clara (no HTML)
app.use('/api', (err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El cuerpo de la petición es demasiado grande.' });
  }
  next(err);
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

module.exports = app;
