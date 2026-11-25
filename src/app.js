/**
 * app.js — Aplicación Express (sin listen).
 * Separada de server.js para poder probarla con supertest sin abrir un puerto,
 * sin iniciar el scheduler y sin abrir el navegador.
 */
const express = require('express');
const path = require('path');

require('./db'); // inicializa la base de datos al cargar

const app = express();
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

app.use(express.json({ limit: '10mb' }));
app.use(express.static(PUBLIC_DIR));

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
