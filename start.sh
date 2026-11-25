#!/usr/bin/env bash
# InmoCitas CRM — lanzador para macOS / Linux
set -e
cd "$(dirname "$0")"

echo ""
echo "  ===================================================="
echo "    InmoCitas CRM — iniciando agenda inmobiliaria"
echo "  ===================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  [ERROR] Node.js no está instalado."
  echo "  Descárgalo desde https://nodejs.org  (versión 18 o superior)"
  echo ""
  read -p "  Presiona Enter para salir..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "  Instalando dependencias por primera vez..."
  echo "  (esto puede tardar 1-2 minutos)"
  echo ""
  npm install
fi

echo "  Iniciando servidor..."
echo ""
node server.js
