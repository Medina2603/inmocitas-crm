/**
 * server.js — Punto de entrada.
 * Pone a escuchar la app de src/app.js, inicia el programador de recordatorios
 * y abre el navegador automáticamente (salvo NO_OPEN=1).
 */
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

// Variables de .env (si existe), sin dependencias: Node ≥ 20.12 trae loadEnvFile.
// Las variables ya definidas en el entorno tienen prioridad.
const ENV_FILE = path.join(__dirname, '.env');
if (fs.existsSync(ENV_FILE) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(ENV_FILE);
}

const app = require('./src/app'); // Express + base de datos
const scheduler = require('./src/scheduler');

const PORT = process.env.PORT || 3000;

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin'
      ? `open "${url}"`
      : process.platform === 'win32'
        ? `start "" "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

const db = require('./src/db');

db.ready
  .then(() => {
    app.listen(PORT, onListen);
  })
  .catch(() => process.exit(1));

function onListen() {
  const url = `http://localhost:${PORT}`;
  console.log('\n  ─────────────────────────────────────────────');
  console.log('   Visitas CRM  ·  agenda de visitas comerciales');
  console.log('  ─────────────────────────────────────────────');
  console.log(`   ▶ Abre:  ${url}`);
  console.log('   ▶ Cierra esta ventana para detener el servidor.\n');
  console.log(
    `  ✓ Base de datos: ${db.kind === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'SQLite local'}.`
  );
  if (process.env.AUTH_PASSWORD) console.log('  ✓ Inicio de sesión activo (AUTH_PASSWORD).');
  if (process.env.AGENT_ENABLED === '1') {
    console.log(`  ✓ Asistente de IA activo (${process.env.AGENT_MODEL || 'modelo por defecto'}).`);
  }
  scheduler.start();
  if (process.env.NO_OPEN !== '1') openBrowser(url);
}
