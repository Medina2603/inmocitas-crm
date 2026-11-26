# Visitas CRM 🗂️

Agenda para un **asesor comercial que visita negocios** (tiendas, restaurantes,
droguerías…) para ofrecer el software de su empresa. Registra cada visita con el
negocio y la persona de contacto, envía **recordatorios por correo** y avisa cuándo
**llamar al cliente** antes de ir. Incluye un **asistente de IA con tool calling**
para agendar y actualizar visitas escribiendo en lenguaje natural.

![stack](https://img.shields.io/badge/Node.js-Express-1c2b4a) ![db](https://img.shields.io/badge/SQLite-better--sqlite3-16a34a) ![ia](https://img.shields.io/badge/IA-Ollama%20%7C%20OpenAI--compatible-7c3aed) ![tests](https://img.shields.io/badge/tests-85%20%2B%20eval%2019%2F19-2f6df6)

![Dashboard](docs/capturas/dashboard.jpg)

| Calendario (vista mes)                      | Asistente de IA                           |
| ------------------------------------------- | ----------------------------------------- |
| ![Calendario](docs/capturas/calendario.jpg) | ![Asistente](docs/capturas/asistente.jpg) |

<sub>Capturas con los datos de demostración incluidos (negocios y correos ficticios).</sub>

---

## ✨ Qué incluye

- **Dashboard**: visitas de hoy, próximas, clientes por contactar y visitas realizadas.
- **Calendario** con vistas **día / semana / mes** y colores por estado.
- **Lista de visitas** con buscador (negocio, contacto, teléfono, dirección) y filtros.
- **Clientes**: negocios de la cartera con su contacto, número de visitas y última visita.
- **Recordatorios por correo** 24 h, 2 h y 30 min antes, y alerta de **“llamar al cliente”**
  si aún no se marcó como contactado. Llegan al **correo del negocio** (Gmail / Workspace).
- **Asistente de IA** (opcional): _“Agenda a la Ferretería El Martillo el viernes a las 3”_,
  _“Ya llamé a Carlos”_, _“La visita de la panadería ya la hice”_. Los cambios siempre
  se confirman con un botón.
- **Inicio de sesión** con contraseña para publicar la app en internet.
- **Respaldo y restauración** (JSON), **modo oscuro** y diseño **adaptado a celular**.

---

## 🚀 Instalación y uso

Requisito: [Node.js 20 o superior](https://nodejs.org).

```bash
npm install      # solo la primera vez
npm start        # abre http://localhost:3000
```

O doble clic en **`start.sh`** (macOS / Linux) o **`start.bat`** (Windows).

La configuración opcional va en un archivo **`.env`** (copia `.env.example`). Sin `.env`
la app funciona en local, sin contraseña y sin asistente.

### Correo del negocio (Gmail)

1. Activa la verificación en dos pasos en la cuenta de Google del negocio.
2. Crea una **contraseña de aplicación** en https://myaccount.google.com/apppasswords.
3. En la app: **Configuración** → correo del negocio, cuenta Gmail y esa contraseña.
4. **Enviar correo de prueba** para verificar.

---

## 🤖 Asistente de IA

### Activarlo en local (gratis, con Ollama)

```bash
brew install ollama                          # o https://ollama.com/download
ollama serve                                 # en una terminal
ollama pull qwen3:4b-instruct-2507-q4_K_M    # ~2,5 GB, una sola vez
echo "AGENT_ENABLED=1" >> .env
npm start                                    # aparece "Asistente" en el menú
```

También funciona con cualquier API compatible con OpenAI
(`AGENT_PROVIDER=openai`, `AGENT_BASE_URL`, `AGENT_MODEL`, `AGENT_API_KEY`).

### Cómo funciona

```
Usuario ──► POST /api/agent/chat ──► bucle del agente (src/agent/index.js)
                                        │  prompt con tabla de fechas reales
                                        ▼
                                   modelo (Ollama / API OpenAI-compatible)
                                        │  pide herramientas
                    ┌───────────────────┴────────────────────┐
              LECTURA (se ejecuta)                 ESCRITURA (NO se ejecuta)
     buscar_visitas, buscar_cliente      crear, reprogramar, contactado, completar, cancelar
                    │                                        │ valida y deja una acción pendiente
                    ▼                                        ▼
        src/services/appointments.js   ◄── POST /api/agent/actions/:id/confirm (botón)
```

- Las herramientas llaman al **mismo servicio** que la API REST; el modelo nunca escribe SQL.
- Toda escritura queda **pendiente** hasta que el usuario pulsa **Confirmar**
  (guardrail determinístico: no depende de que el modelo “decida” preguntar).
- Límite de 5 rondas y 4 herramientas por ronda; cada turno se registra en la tabla
  **`agent_logs`** (herramientas, tokens, duración, errores).
- `npm test` usa un **modelo simulado**; `npm run eval:agent` evalúa el modelo real con
  19 frases en español y reporta aciertos, latencia y tokens.

### Qué falló primero y cómo se resolvió

| Problema observado en las pruebas                                                                 | Solución                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qwen3:4b` es un modelo “pensante”: 50–80 s por respuesta y el razonamiento se colaba en el texto | Variante **instruct** del mismo tamaño (≈1,7 s de media) y limpieza de bloques `<think>`                                                                                |
| Calculaba mal “el lunes” o “mañana”                                                               | El prompt incluye una **tabla de fechas reales**; el modelo copia, no calcula                                                                                           |
| Al reprogramar o completar debía encadenar “buscar id → modificar” y se quedaba en el primer paso | Las herramientas de cambio reciben **el nombre** (“panadería”, “Carlos”) y el **servidor resuelve** la visita; si es ambigua, devuelve los candidatos para que pregunte |
| Inventaba fecha y hora cuando el usuario no las decía                                             | El servidor rechaza crear o reprogramar si el mensaje no menciona ningún día u hora                                                                                     |
| Arrastraba el negocio del mensaje anterior como filtro (“¿qué tengo mañana?” → “no tienes nada”)  | El filtro de texto solo se aplica si el usuario lo dijo en el mensaje actual                                                                                            |
| Filtraba por estado “pendiente” sin que se pidiera y pedía dirección y correo para crear          | Reglas y ejemplos concretos en el prompt                                                                                                                                |

Resultado con `qwen3:4b-instruct-2507` en un MacBook M1 Pro: **19/19 casos** de la
evaluación, ≈1,7 s por respuesta.

---

## 🔐 Publicarla gratis: Render + Neon + Brevo + cron-job.org

```
cron-job.org ──cada 10 min──► GET /api/cron/tick ──► Render (web gratis, Node)
                                                    │  SQL         │ HTTPS
                                                    ▼              ▼
                                         Neon (PostgreSQL)   Brevo (correo)
```

- **Render gratis** duerme la app tras 15 min sin visitas y **bloquea SMTP**
  (puertos 25/465/587). Por eso: cron-job.org la mantiene despierta y los correos
  salen por la **API HTTPS de Brevo** (`MAIL_PROVIDER=brevo`).
- **Neon gratis** cuenta horas de cómputo y apaga la base tras 5 min sin uso. El
  programador de recordatorios guarda en memoria las visitas de los próximos días y
  solo consulta la base al recargar (cambio de visita, cambio de día o cada 6 h) o al
  marcar un aviso enviado: la base pasa casi todo el tiempo apagada.
- La misma app usa **SQLite** en local y **PostgreSQL** si existe `DATABASE_URL`. Los
  tests corren contra ambos motores en CI.

### Pasos

1. **Neon** → proyecto nuevo (región `AWS us-east-1` o la más cercana) → copia la
   _connection string_ (`postgres://…?sslmode=require`).
2. **Brevo** → _Senders_: agrega y verifica el correo del negocio → _SMTP & API_ →
   crea una **API key**.
3. **Render** → _New → Blueprint_ → este repositorio (usa `render.yaml`). Completa
   `DATABASE_URL`, `AUTH_PASSWORD`, `BREVO_API_KEY` y `MAIL_FROM`. `SESSION_SECRET` y
   `CRON_SECRET` se generan solos. El esquema se crea al primer arranque.
4. **cron-job.org** → nuevo cron cada **10 minutos** a
   `https://<tu-app>.onrender.com/api/cron/tick?key=<CRON_SECRET>`.
5. Entra con `AUTH_PASSWORD`, abre **Configuración**, escribe el correo del negocio y
   pulsa **Enviar correo de prueba**.

| Variable                     | Para qué                                                  |
| ---------------------------- | --------------------------------------------------------- |
| `DATABASE_URL`               | PostgreSQL (Neon). Sin ella, SQLite local                 |
| `AUTH_PASSWORD`              | Inicio de sesión (sin ella, cualquiera vería los datos)   |
| `SESSION_SECRET`             | Firma la cookie de sesión                                 |
| `CRON_SECRET`                | Clave de `/api/cron/tick`                                 |
| `MAIL_PROVIDER=brevo`        | Correo por API HTTPS                                      |
| `BREVO_API_KEY`, `MAIL_FROM` | Credencial de Brevo y remitente verificado                |
| `TZ=America/Bogota`          | Las visitas se guardan en hora local                      |
| `TRUST_PROXY=1`, `NO_OPEN=1` | Detrás del proxy HTTPS; no abrir navegador en el servidor |
| `SEED_DEMO=0`                | No crear visitas de ejemplo en producción                 |

El asistente de IA queda apagado en producción (no se define `AGENT_ENABLED`).

---

## 🔌 API REST

| Método          | Ruta                                | Descripción                                    |
| --------------- | ----------------------------------- | ---------------------------------------------- |
| GET             | `/api/health`                       | Salud (pública)                                |
| GET / POST      | `/api/auth/me`, `/login`, `/logout` | Sesión (pública)                               |
| GET / POST      | `/api/appointments`                 | Listar / crear visita (+ correo)               |
| GET / PUT / DEL | `/api/appointments/:id`             | Consultar / editar / eliminar                  |
| PATCH           | `/api/appointments/:id/complete`    | Marcar realizada                               |
| PATCH           | `/api/appointments/:id/contacted`   | Marcar contactado                              |
| GET / PUT       | `/api/settings`                     | Configuración (la contraseña sale enmascarada) |
| POST            | `/api/settings/test`                | Correo de prueba                               |
| GET / POST      | `/api/backup/export`, `/import`     | Respaldo JSON                                  |
| GET             | `/api/cron/tick?key=…`              | Revisión de recordatorios (cron externo)       |
| GET             | `/api/agent/status`                 | Estado del asistente                           |
| POST            | `/api/agent/chat`                   | Turno del asistente                            |
| POST            | `/api/agent/actions/:id/confirm`    | Ejecutar la acción propuesta                   |
| POST            | `/api/agent/actions/:id/cancel`     | Descartarla                                    |

Con `AUTH_PASSWORD` definida, todo salvo salud, sesión y cron responde `401` sin sesión.

**Validación.** Crear o editar una visita responde `400` con
`{ "error": "mensaje", "errors": { "campo": "mensaje" } }` si falta la fecha, la hora o
**el negocio y la persona a la vez**; si la fecha no existe (`2026-02-31`) o la hora no es
`HH:MM` en 24 h; si el correo, el teléfono (mín. 7 dígitos), el estado o `contacted`
no son válidos, o si un texto supera su largo máximo (negocio y contacto 120,
dirección 200, notas 2000). Al importar, en modo **agregar** se omiten las visitas
inválidas y en modo **reemplazar** se rechaza el archivo completo sin borrar nada.

---

## 🗂️ Estructura

```
server.js                 Arranque: lee .env, espera la base, listen, scheduler
render.yaml               Blueprint de Render (servicio web gratis)
src/
├── app.js                App de Express sin listen (rutas, estáticos, sesión)
├── auth.js               Inicio de sesión con contraseña (cookie firmada HMAC)
├── db.js                 SQLite o PostgreSQL (DATABASE_URL) con la misma interfaz async
├── demo-data.js          Visitas de demostración
├── validation.js         Validación y normalización de una visita
├── services/            appointments (visitas) y settings (ajustes con caché)
├── mailer.js             Gmail SMTP o Brevo (HTTPS), plantillas, .ics
├── scheduler.js          Recordatorios con copia en memoria (node-cron + /api/cron/tick)
├── agent/                Asistente: config, cliente LLM, fechas, herramientas, bucle
└── routes/               appointments, settings, backup, agent, cron
public/                   SPA en HTML + JS + CSS (index.html, login.html, js/, css/)
tests/                    node:test + supertest; agent.eval.js evalúa el modelo real
docs/capturas/            Capturas del README
.github/workflows/ci.yml  Lint y tests en Node 20/22/24 y tests contra PostgreSQL
```

---

## 🧪 Desarrollo

```bash
npm test             # 85 pruebas: SQLite temporal, correo y modelo simulados
TEST_DATABASE_URL=postgres://… npm test   # las mismas pruebas contra PostgreSQL
npm run lint         # ESLint + Prettier
npm run format       # aplica el formato
npm run eval:agent   # evaluación con el modelo real (requiere ollama serve)
```

Para pruebas manuales sin tocar la base real:
`INMOCITAS_DATA_DIR=/tmp/visitas-test PORT=3999 NO_OPEN=1 node server.js`

## 🛠️ Tecnologías

Node.js · Express · SQLite (better-sqlite3) · PostgreSQL (pg, Neon) · Nodemailer · Brevo · node-cron ·
JavaScript sin framework · Tailwind CSS · Ollama / APIs compatibles con OpenAI ·
node:test · supertest · ESLint · Prettier · GitHub Actions.

## 📄 Licencia

MIT.
