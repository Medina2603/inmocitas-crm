/**
 * server.js — Punto de entrada.
 * Levanta Express, sirve el frontend desde /public, monta la API REST,
 * inicia el programador de recordatorios y abre el navegador automáticamente.
 */
const express = require('express');
const path = require('path');
const { exec } = require('child_process');

const db = require('./src/db'); // inicializa la base de datos al cargar
const scheduler = require('./src/scheduler');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// API
app.use('/api/appointments', require('./src/routes/appointments'));
app.use('/api/settings', require('./src/routes/settings'));
app.use('/api/backup', require('./src/routes/backup'));

// Salud
app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin'
      ? `open "${url}"`
      : process.platform === 'win32'
      ? `start "" "${url}"`
      : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log('\n  ─────────────────────────────────────────────');
  console.log('   InmoCitas CRM  ·  agenda inmobiliaria local');
  console.log('  ─────────────────────────────────────────────');
  console.log(`   ▶ Abre:  ${url}`);
  console.log('   ▶ Cierra esta ventana para detener el servidor.\n');
  scheduler.start();
  if (process.env.NO_OPEN !== '1') openBrowser(url);
});
