/**
 * server.js — Punto de entrada.
 * Pone a escuchar la app de src/app.js, inicia el programador de recordatorios
 * y abre el navegador automáticamente (salvo NO_OPEN=1).
 */
const { exec } = require('child_process');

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

app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log('\n  ─────────────────────────────────────────────');
  console.log('   Visitas CRM  ·  agenda de visitas comerciales');
  console.log('  ─────────────────────────────────────────────');
  console.log(`   ▶ Abre:  ${url}`);
  console.log('   ▶ Cierra esta ventana para detener el servidor.\n');
  scheduler.start();
  if (process.env.NO_OPEN !== '1') openBrowser(url);
});
