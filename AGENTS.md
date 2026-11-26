# AGENTS.md — Visitas CRM (repo `inmocitas-crm`)

Guía para cualquier agente de código (Codex, Claude Code, etc.) en este repositorio.
Léela completa antes de tocar código. `CLAUDE.md` solo importa este archivo: **esta
es la única fuente de verdad**; si cambias algo de la guía, cámbialo aquí.

Idioma del proyecto: **español** (UI, comentarios, commits, mensajes al usuario).

---

## 0. Traspaso — dónde quedó el trabajo (25-nov-2026)

### Estado de git

- `main` (= `origin/main`): visitas comerciales, asistente de IA, login (todo lo anterior).
- `feat/postgres-render` (subida, **sin unir**): soporte PostgreSQL (Neon), correo por
  Brevo, programador con copia en memoria, `/api/cron/tick`, `render.yaml`, job de CI
  con Postgres. 85 pruebas en SQLite y en Postgres; eval del asistente 19/19 en ambos.
- Antes de cualquier tarea: `git status`, `git branch -a`, `npm test`, `npm run lint`.
- Postgres local para pruebas: `docker run -d --name visitas-pg -e POSTGRES_PASSWORD=postgres
-e POSTGRES_DB=visitas_test -p 55432:5432 postgres:17-alpine` y
  `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:55432/visitas_test npm test`.

### Tareas pendientes, en orden

1. Unir `feat/postgres-render` a `main` (con aprobación de Nicolás).
2. Despliegue (cuentas NUEVAS, separadas de la otra app de Nicolás): Neon (proyecto
   nuevo), Brevo (verificar el correo del negocio como remitente), Render (Blueprint con
   `render.yaml`), cron-job.org cada 10 min a `/api/cron/tick?key=CRON_SECRET`.
   Pasos detallados en el README. Las credenciales las pone Nicolás en Render; nunca en
   el chat ni en git.
3. Probar en producción: login, crear visita, correo de prueba, revisar en Neon que el
   cómputo no quede encendido todo el día.

### Lecciones de las sesiones anteriores

- **No abrir `data/inmocitas.db` ni siquiera en solo lectura**: SQLite modifica
  el archivo `-shm`. Todo se prueba con `INMOCITAS_DATA_DIR`.
- `tests/helpers.js` debe requerirse **antes** que cualquier módulo de `src/`.
- Si `npm test` falla con `listen EPERM` en el sandbox de Codex, repetir con permiso
  para que Supertest abra un puerto local.
- El filtro SQL del scheduler usa la fecha real de SQLite (`date('now')`): los tests
  del scheduler crean citas en el futuro real y simulan solo el reloj de JS.
- `qwen3:4b` (sin sufijo) es un modelo **pensante**: ignora `think:false`, tarda
  50–80 s y mete su razonamiento en la respuesta. Usar la variante **instruct**.
- Los modelos pequeños fallan encadenando herramientas, inventan fechas y arrastran
  nombres de mensajes anteriores: por eso los guardrails viven en el **servidor**
  (ver §6). Cualquier cambio al prompt o a las herramientas: correr `npm run eval:agent`.
- Render gratis bloquea SMTP (25/465/587) desde sept. 2025: en producción, Brevo por HTTPS.
- Neon gratis: 100 CU-h/mes por proyecto y suspensión tras 5 min sin uso. Consultar la
  base cada minuto la mantendría encendida (~180 CU-h): el scheduler usa copia en memoria.
- `npm run lint` incluye `prettier --check`: correr `npm run format` antes de commitear.
- GitHub tuvo errores 502 al crear el repo; si `gh` falla, reintentar con pausa.

---

## 1. Qué es

Agenda para un **asesor comercial que visita negocios** (tiendas, restaurantes,
droguerías…) para ofrecer el software de la empresa de Nicolás. Cada visita tiene
negocio, persona de contacto, fecha y hora. Recordatorios por correo (24 h, 2 h,
30 min) y alerta de “llamar al cliente” al **correo del negocio**. Asistente de IA
opcional para agendar escribiendo.

Usuario real: el hermano de Nicolás, desde el celular. Dueño: Nicolás Medina
(estudiante de Ingeniería de Software, busca empleo junior): el proyecto también es
**pieza de portafolio** (código limpio, README al día, demo, CI en verde).

---

## 2. ⚠️ Límites — leer primero

1. `data/inmocitas.db` puede tener **datos reales** de clientes y la contraseña de
   aplicación de Gmail. No abrirla, no imprimir su contenido, no copiarla a fixtures,
   tests ni commits. Para pruebas usar `INMOCITAS_DATA_DIR=<carpeta temporal>`.
2. `bzsnapshot_2026-10-22-*.zip` e `inmocitas-crm.zip` en la carpeta padre **no se
   tocan** (el primero son backups de PostgreSQL de otro cliente).
3. Repositorio **privado**: `git@github.com:Medina2603/inmocitas-crm.git`. Trabajar
   por ramas. No unir a `main` ni hacer push a `main` sin aprobación de Nicolás.
   No subir `data/*.db` ni `.env`.
4. No enviar correos reales en pruebas: SMTP vacío, Ethereal o mailer simulado.
5. La app publicada **siempre** con `AUTH_PASSWORD`.

---

## 3. Stack

| Capa          | Tecnología                                                                     |
| ------------- | ------------------------------------------------------------------------------ |
| Backend       | Node.js ≥ 20, Express 4 (CommonJS)                                             |
| Base de datos | SQLite (local) o PostgreSQL con `DATABASE_URL` (Neon); interfaz async común    |
| Correo        | Gmail SMTP (local) o Brevo por HTTPS (`MAIL_PROVIDER=brevo`, producción)       |
| Tareas        | `node-cron` 4, cada minuto                                                     |
| IA            | Ollama (API nativa) o API compatible con OpenAI, vía `fetch` (sin SDK)         |
| Frontend      | SPA en HTML + JS sin framework + Tailwind por CDN + `public/css/styles.css`    |
| Calidad       | `node:test` + `supertest`, ESLint 9 + Prettier, GitHub Actions (Node 20/22/24) |

Sin build ni TypeScript. Sin dependencias nuevas salvo necesidad clara.

---

## 4. Comandos

```bash
npm install
npm start                    # http://localhost:3000 (lee .env si existe)

# Pruebas manuales: base temporal, sin navegador
INMOCITAS_DATA_DIR=/tmp/visitas-test PORT=3999 NO_OPEN=1 node server.js
INMOCITAS_DATA_DIR=/tmp/visitas-test AGENT_ENABLED=1 PORT=3999 NO_OPEN=1 node server.js
INMOCITAS_DATA_DIR=/tmp/visitas-test AUTH_PASSWORD=prueba PORT=3999 NO_OPEN=1 node server.js

npm test                     # 77 pruebas, modelo y correo simulados
npm run lint
npm run format
ollama serve                 # en otra terminal, para el asistente
npm run eval:agent           # evaluación con el modelo real
```

Variables: ver `.env.example`.

---

## 5. Arquitectura

```
server.js               lee .env, app.listen(), scheduler.start(), abre navegador (salvo NO_OPEN=1)
src/app.js              Express: estáticos, /api/auth, requireAuth, rutas, JSON inválido → 400
src/auth.js             AUTH_PASSWORD → cookie httpOnly firmada (HMAC), límite de intentos
src/db.js               adaptador SQLite/PostgreSQL: all/get/run/tx, esquema, migraciones, semilla
src/services/settings.js  ajustes con caché en memoria (eventos `changed`)
src/validation.js       validateAppointment(body, {partial}) → { ok, errors, values }
src/services/appointments.js   list/get/create/update/remove/complete/setContacted/findClients
src/mailer.js           sendMail (nunca lanza), notifyCreated, sendReminder, sendCallAlert, .ics, escapeHtml
src/scheduler.js        tick(): copia en memoria de visitas próximas; ventanas 24h/2h/30min y llamada a 26h
src/routes/cron.js      GET /api/cron/tick?key=CRON_SECRET (cron externo, sin sesión)
src/agent/config.js     variables AGENT_* (apagado por defecto)
src/agent/llm.js        createLlm(): Ollama /api/chat o /chat/completions; ping()
src/agent/dates.js      tabla de fechas para el prompt; human() → "lunes 30 de noviembre, 3:00 p. m."
src/agent/tools.js      definiciones; READ (se ejecutan); WRITE (preparan acción); resolveVisit()
src/agent/index.js      chat(): bucle, guardrails, acciones pendientes, agent_logs; confirm/cancel
src/routes/             appointments, settings, backup, agent
public/                 index.html, login.html, js/api.js (API, modo demo), js/ui.js, js/app.js, css/styles.css
tests/                  *.test.js (npm test) y agent.eval.js (modelo real)
```

### Modelo de datos

`appointments`: `id, client_name (contacto), business_name (negocio), phone, email,
address, date (YYYY-MM-DD), time (HH:MM 24h), notes, status
(pendiente|confirmada|completada|cancelada), contacted, reminder_24, reminder_2,
reminder_30, call_alert, created_at, updated_at`. Obligatorios: fecha, hora y
**negocio o contacto**.

`settings`: `advisor_name, advisor_email (correo del negocio, recibe avisos),
advisor_phone, smtp_user, smtp_pass, notify_on_create, reminders_enabled`.

`agent_logs`: un registro por turno del asistente (mensaje, respuesta, herramientas
en JSON, acción propuesta, tokens, duración, error).

Fechas y horas en **texto, hora local** del servidor (en un hosting: `TZ`).

### API

Ver tabla en el README. Errores de validación:
`400 { error, errors: { campo: mensaje } }`. Con `AUTH_PASSWORD`, todo salvo
`/api/health` y `/api/auth/*` responde `401` sin sesión.

---

## 6. Reglas de trabajo

- **Leer antes de editar** y cambios mínimos.
- Si cambias estructura o endpoints, actualiza README y esta guía en el mismo cambio.
- **Validar siempre con `src/validation.js`** (o a través del servicio) todo dato de
  visita que entre por la API o por el agente.
- **SQL siempre con parámetros** (`?`), en dialecto común a SQLite y PostgreSQL
  (`RETURNING`, `ON CONFLICT`, `LOWER … LIKE … ESCAPE`); sin funciones de un solo motor.
  Las marcas de tiempo las pone la app (`db.nowLocal()`). La única interpolación permitida es el nombre de
  columna en `scheduler.js` (lista fija `WINDOWS`).
- `mailer.sendMail` nunca lanza. Todo dato del usuario que vaya a HTML de correo pasa
  por `escapeHtml` (la función `row` ya lo hace).
- Reprogramar (cambiar fecha u hora) **reinicia** `reminder_*` y `call_alert`.
- Nada de credenciales en código, logs ni commits. `smtp_pass` se devuelve como
  `********` y `PUT` ignora ese valor.
- **Asistente**: el modelo nunca escribe SQL ni ejecuta escrituras. Las escrituras
  solo se preparan y el usuario las confirma (`/actions/:id/confirm`). Los guardrails
  van en el servidor: resolver la visita por nombre, rechazar fechas no mencionadas,
  ignorar filtros arrastrados, límite de rondas. Cambios al prompt o herramientas →
  `npm run eval:agent` (y agregar el caso que falló).
- Todo cambio de lógica va con su test. Los tests simulan el mailer y el modelo.
- UI en español de Colombia, 12 h para el usuario y 24 h en datos. Revisar la vista
  de celular (390 px) en cambios de interfaz.
- Commits en español con prefijo convencional, un tema por commit.
- Antes de decir “listo”: `npm test` y `npm run lint` en verde, servidor con base
  temporal, `curl` y revisión en navegador. Si no puedes abrir un navegador, dilo.
- Al terminar una tarea: actualizar §0 y §7.

---

## 7. Roadmap

### Hecho ✅

- Fase 0: git, bug de banderas al reprogramar, validación de la API.
- Fase 1: tests, ESLint + Prettier, CI, app separada de `listen`.
- Fase 1.5: dependencias sin vulnerabilidades, capa de servicio.
- Visitas comerciales: campo negocio, textos, correos, vista de celular.
- Fase 2 (agente): tool calling con Ollama, endpoint y panel de chat, confirmación
  antes de cambios, límites, `agent_logs` con tokens, evaluación 19/19, README.
- Inicio de sesión para publicar.

### Siguiente

- [ ] Unir `feat/visitas-comerciales` a `main` (con aprobación).
- [ ] Despliegue gratuito con disco persistente, siempre encendido y `TZ` (ver §0).
- [ ] Respaldo automático de la base en el hosting (exportar JSON periódico o copia del archivo).
- [ ] Canal externo opcional: WhatsApp para que el cliente confirme la visita.
- [ ] Varios asesores (usuarios) si la empresa crece; luego PostgreSQL.

---

## 8. Cómo arrancar en un chat nuevo

> Lee AGENTS.md completo, sobre todo §0. Verifica el estado con `git status`,
> `npm test` y `npm run lint`. Luego sigue con la siguiente tarea pendiente de §0
> y dime qué encontraste antes de unir nada a `main`.
