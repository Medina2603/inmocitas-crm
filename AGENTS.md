# AGENTS.md — InmoCitas CRM

Guía para cualquier agente de código (Codex, Claude Code, etc.) en este repositorio.
Léela completa antes de tocar código. `CLAUDE.md` solo importa este archivo: **esta
es la única fuente de verdad**; si cambias algo de la guía, cámbialo aquí.

Idioma del proyecto: **español** (UI, comentarios, commits, mensajes al usuario).

---

## 0. Traspaso — dónde quedó el trabajo (25-nov-2026)

### Estado de git

- `main` (= `origin/main`): Fase 0 completa (git, bug §2.1, validación de la API).
- **`feat/fase-1-calidad`** (subida a `origin`, **sin unir a `main`**):
  capturas en el README + toda la Fase 1 (app separada de `listen`, 42 tests,
  ESLint + Prettier, GitHub Actions). **CI en verde en Node 20, 22 y 24.**
- Antes de cualquier tarea nueva: `git status`, `git branch -a`, `npm test`,
  `npm run lint`. Todo debe estar en verde.

### Tareas pendientes, en orden

**Tarea 1 — Unir la Fase 1 a `main`** (solo si Nicolás lo aprueba):

```bash
git checkout main && git merge --ff-only feat/fase-1-calidad && git push
git branch -d feat/fase-1-calidad && git push origin --delete feat/fase-1-calidad
```

**Tarea 2 — Actualizar dependencias vulnerables** (rama `chore/actualizar-dependencias`).
`npm audit` reporta problemas en dependencias de producción:

| Paquete                                         | Actual | Problema                  | Arreglo                                                                                                                                                     |
| ----------------------------------------------- | ------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `express` (→ `body-parser`, `qs`, `proxy-addr`) | 4.22.2 | crítica / alta / moderada | `npm audit fix` (sin cambios de versión mayor; Express 4 sigue)                                                                                             |
| `nodemailer`                                    | 6.10.1 | alta                      | subir a la última mayor (10.x). Revisar el changelog: `createTransport({ service: 'gmail', auth })`, `icalEvent` y `attachments` se usan en `src/mailer.js` |
| `node-cron` (→ `uuid`)                          | 3.0.3  | moderada                  | subir a 4.x. Revisar el changelog: `src/scheduler.js` solo usa `cron.schedule('* * * * *', fn)`                                                             |

Pasos: un commit por paquete, `npm test` + `npm run lint` después de cada uno,
`npm audit --omit=dev` al final (objetivo: 0 vulnerabilidades en producción).
Verificar a mano que el servidor arranca y que el scheduler imprime
"Programador de recordatorios activo". Para probar un correo real **sin** usar
Gmail, usar Ethereal (`nodemailer.createTestAccount()`) en un script aparte,
nunca credenciales reales. No tocar Express 5 en esta tarea.

**Tarea 3 — Capa de datos antes del agente** (rama `refactor/capa-de-datos`).
Hoy el SQL de citas vive dentro de `src/routes/appointments.js`. El agente de la
Fase 2 debe llamar a las mismas funciones que la API, así que primero:

- Crear `src/services/appointments.js` con funciones puras de dominio:
  `list({ from, to, status, q })`, `get(id)`, `create(data)`, `update(id, data)`
  (incluye el reinicio de banderas al cambiar fecha/hora), `remove(id)`,
  `complete(id)`, `setContacted(id, bool)`, `findClients(q)`.
- Todas validan con `src/validation.js` y lanzan un error tipado
  (p. ej. `class ValidationError { errors }`, `class NotFoundError`) que las
  rutas traducen a 400 / 404 con el mismo formato `{ error, errors }` de hoy.
- Las rutas quedan delgadas (parsear → llamar servicio → responder).
- Los tests actuales de `tests/appointments.test.js` deben seguir pasando **sin
  cambios** (son el contrato de la API). Agregar `tests/services.test.js`.
- El envío de notificaciones al crear (`notify_on_create`) se queda en la ruta,
  no en el servicio.

**Tarea 4 — Fase 2: agente de IA** (ver §7). Empezar por el módulo `src/agent/`
con tool calling sobre `src/services/appointments.js`. Decisiones a consultar
con Nicolás antes de empezar: proveedor (Claude u OpenAI) y modelo (consultar la
documentación oficial del proveedor para el nombre de modelo vigente; no
escribirlo de memoria). La API key va en variable de entorno
(`.env`, ya ignorado por git), nunca en la base ni en el código.

### Lecciones de las sesiones anteriores

- **No abrir `data/inmocitas.db` ni siquiera en solo lectura**: SQLite modifica
  el archivo `-shm` al abrirla. Todo se prueba con `INMOCITAS_DATA_DIR`.
- Los tests corren cada archivo en su propio proceso; `tests/helpers.js` debe
  requerirse **antes** que cualquier módulo de `src/` (fija la base temporal).
- El filtro SQL del scheduler usa la fecha real de SQLite (`date('now')`), por
  eso los tests del scheduler crean citas en el futuro real y simulan solo el
  reloj de JS (`mock.timers`). Mantener ese enfoque.
- GitHub tuvo errores 502 al crear el repo; si `gh` falla, reintentar con pausa.
- `npm run lint` incluye `prettier --check`: correr `npm run format` antes de commitear.

---

## 1. Qué es

CRM **local** para que un asesor inmobiliario gestione citas con clientes:
dashboard, calendario (día/semana/mes), lista con filtros, clientes, recordatorios
automáticos por correo (24 h, 2 h, 30 min) y alerta de "llamar al cliente".
Datos en un archivo SQLite que nunca se borra solo.

Dueño: Nicolás Medina (estudiante de Ingeniería de Software, busca empleo junior).
Este proyecto es **pieza de portafolio**: cada mejora debe poder mostrarse en una
entrevista (código limpio, README al día, capturas, demo funcionando, CI en verde).

---

## 2. ⚠️ Límites — leer primero

1. `data/inmocitas.db` puede tener **datos reales** de clientes y la contraseña
   de aplicación de Gmail en la tabla `settings`. No abrirla, no imprimir su
   contenido, no copiarla a fixtures, tests ni commits. Para pruebas usar
   `INMOCITAS_DATA_DIR=<carpeta temporal>` (ver §4).
2. `bzsnapshot_2026-10-22-*.zip` e `inmocitas-crm.zip` en la carpeta padre **no
   se tocan** (el primero son backups de PostgreSQL de otro cliente).
3. Repositorio **privado**: `git@github.com:Medina2603/inmocitas-crm.git`.
   Trabajar por ramas (`feat/…`, `fix/…`, `chore/…`, `refactor/…`, `docs/…`).
   No unir a `main` ni hacer push a `main` sin aprobación de Nicolás.
   No subir `data/*.db` ni `.env` (ya están en `.gitignore`).
4. No enviar correos reales en pruebas: SMTP vacío o Ethereal.

---

## 3. Stack

| Capa          | Tecnología                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Backend       | Node.js ≥ 18 para usar la app, ≥ 20 para tests/lint. Express 4 (CommonJS, `require`)                     |
| Base de datos | SQLite vía `better-sqlite3` (síncrono), modo WAL                                                         |
| Correo        | Nodemailer + Gmail SMTP (contraseña de aplicación)                                                       |
| Tareas        | `node-cron`, cada minuto                                                                                 |
| Frontend      | SPA en HTML + JavaScript puro + Tailwind por CDN + `public/css/styles.css`, modo oscuro con clase `dark` |
| Calidad       | `node:test` + `supertest`, ESLint 9 (flat config) + Prettier, GitHub Actions                             |
| Arranque      | `start.sh` / `start.bat` (instala deps si faltan y abre el navegador)                                    |

Sin build, sin TypeScript, sin framework de frontend. Mantenerlo así salvo que se
decida migrar explícitamente.

---

## 4. Comandos

```bash
npm install                 # primera vez
npm start                   # http://localhost:3000 y abre el navegador (base real: NO usar en pruebas)

# Pruebas manuales: base temporal, sin navegador, sin tocar data/
INMOCITAS_DATA_DIR=/tmp/inmocitas-test PORT=3999 NO_OPEN=1 node server.js
curl -s http://localhost:3999/api/health

npm test                    # node:test + supertest, base temporal y correo simulado
npm run lint                # ESLint + prettier --check (lo mismo que corre CI)
npm run format              # aplica Prettier + eslint --fix
```

Si el entorno no tiene red, `npm install` puede fallar: los tests y el lint
funcionan sin red una vez instaladas las dependencias.

---

## 5. Arquitectura

```
server.js            app.listen(), scheduler.start() y abre navegador (salvo NO_OPEN=1)
src/app.js           Express sin listen: estáticos /public, API /api/*, JSON inválido → 400, fallback SPA
src/db.js            Abre SQLite (carpeta data/ o INMOCITAS_DATA_DIR), crea esquema, settings por defecto y semilla demo (solo si la tabla está vacía)
src/validation.js    validateAppointment(body, {partial}) → { ok, errors, values } y badRequest(res, errors)
src/mailer.js        getSettings(), sendMail(), plantillas HTML, .ics, notifyNewAppointment,
                     sendClientConfirmation, sendReminder, sendCallAlert, verify
src/scheduler.js     tick() cada minuto: ventanas 24h/2h/30min (±6 min) y alerta de llamada a 26h
src/routes/*.js      appointments (CRUD + complete/contacted), settings (+ prueba SMTP), backup (export/import JSON)
public/index.html    Shell de la SPA (sidebar, topbar, modales)
public/js/api.js     Cliente REST (+ modo demo sin backend). Define el global API
public/js/ui.js      Toasts, modales, tema, formato. Define el global UI
public/js/app.js     Vistas y lógica (dashboard, calendario, citas, clientes, recordatorios, config)
tests/               *.test.js con node:test; helpers.js crea la base temporal (requerirlo primero)
docs/capturas/       Capturas del README (solo datos demo)
.github/workflows/   ci.yml: npm ci, lint y tests en Node 20/22/24
```

### Modelo de datos

`appointments`: `id, client_name*, phone, email, address, date* (YYYY-MM-DD),
time* (HH:MM 24h), notes, status (pendiente|confirmada|completada|cancelada),
contacted (0/1), reminder_24, reminder_2, reminder_30, call_alert (banderas 0/1
para no repetir envíos), created_at, updated_at`.

`settings` (clave/valor): `advisor_name, advisor_email, smtp_user, smtp_pass,
notify_on_create, reminders_enabled`.

Fechas y horas se guardan como **texto en hora local**; el scheduler compara con
`new Date(\`${date}T${time}:00\`)`. No mezclar UTC sin migrar todo.

### API

| Método         | Ruta                              | Uso                             |
| -------------- | --------------------------------- | ------------------------------- |
| GET            | `/api/health`                     | Salud                           |
| GET/POST       | `/api/appointments`               | Listar / crear (+ notificación) |
| GET/PUT/DELETE | `/api/appointments/:id`           | Consultar / editar / eliminar   |
| PATCH          | `/api/appointments/:id/complete`  | Completar                       |
| PATCH          | `/api/appointments/:id/contacted` | Marcar contactado               |
| GET/PUT        | `/api/settings`                   | Leer / guardar config           |
| POST           | `/api/settings/test`              | Correo de prueba                |
| GET            | `/api/backup/export`              | Exportar JSON                   |
| POST           | `/api/backup/import`              | Importar (reemplazar o agregar) |

Errores de validación: `400 { error: "mensaje legible", errors: { campo: "mensaje" } }`.
La UI muestra `error` en un toast. Reglas completas en el README.

---

## 6. Reglas de trabajo

- **Leer antes de editar** y cambios mínimos: no reescribir archivos completos si
  basta con editar una función.
- **No inventar archivos ni endpoints** en el README: si cambias la estructura,
  actualiza README y esta guía en el mismo cambio.
- **Validar siempre con `src/validation.js`** cualquier dato de cita que entre por
  la API o por el agente de IA: nunca insertar `req.body` directo.
- **SQL siempre con parámetros** (`db.prepare(...).run(?)`). La única
  interpolación permitida es el nombre de columna en `scheduler.js`, que viene de
  la lista fija `WINDOWS`.
- `mailer.sendMail` nunca debe lanzar: devuelve `{ ok, message }`. Mantener ese
  contrato en funciones nuevas de correo.
- Las banderas `reminder_*` y `call_alert` evitan envíos duplicados: si cambia la
  fecha u hora de una cita, **reiniciarlas a 0** (hoy lo hace `PUT`; el futuro
  servicio de citas debe conservarlo; hay tests que lo verifican).
- Nada de credenciales en código, logs ni commits. `smtp_pass` vive solo en la
  base local; `GET /api/settings` lo devuelve como `********` y `PUT` ignora ese
  valor: mantener ese comportamiento.
- Todo cambio de lógica va con su test en `tests/`. Los tests requieren
  `tests/helpers.js` antes que cualquier módulo de `src/` y simulan el mailer
  con `mock.method(mailer, 'sendReminder', …)`.
- UI en español de Colombia, formato 12 h en textos al usuario, 24 h en datos.
- Commits en español con prefijo convencional (`feat:`, `fix:`, `test:`,
  `refactor:`, `chore:`, `docs:`, `style:`, `ci:`), un tema por commit.
- Antes de decir "listo": `npm test` y `npm run lint` en verde, levantar el
  servidor con base temporal, probar con `curl` y, si hay cambios de UI,
  revisarla en el navegador. Si no puedes abrir un navegador, dilo explícitamente.
- Al terminar una tarea: marcar `[x]` en §7 y actualizar §0 (estado y siguiente tarea).

---

## 7. Roadmap (en orden sugerido)

### Fase 0 — Base sana ✅

- [x] Verificar que todo arranca (puerto 3999, sin tocar la base real).
- [x] `git init` + `.gitignore` revisado + primer commit + subir a GitHub con README y capturas.
- [x] Reiniciar banderas de recordatorio al reprogramar una cita.
- [x] Validación de entrada en la API (`src/validation.js`).

### Fase 1 — Calidad ✅ (en `feat/fase-1-calidad`, pendiente de unir)

- [x] Tests con `node:test` + `supertest`: CRUD de citas y `scheduler.tick()` con reloj simulado.
- [x] ESLint + Prettier y script `npm run lint`.
- [x] GitHub Actions: instalar, lint y tests en cada push.
- [x] Separar `app` de `listen` para poder testear.

### Fase 1.5 — Mantenimiento

- [ ] Actualizar dependencias vulnerables (Tarea 2 de §0).
- [ ] Capa de datos `src/services/appointments.js` (Tarea 3 de §0).

### Fase 2 — Agente de IA (objetivo de portafolio)

Meta: poder responder con verdad "sí, puse en producción un agente con LLM y
tool calling" en postulaciones.

- [ ] Módulo `src/agent/` con un LLM (Claude u OpenAI) y **tool calling** sobre
      funciones propias: `listar_citas`, `crear_cita`, `reprogramar_cita`,
      `marcar_contactado`, `buscar_cliente`. Las herramientas llaman a
      `src/services/appointments.js`, nunca SQL generado por el modelo.
- [ ] Endpoint `POST /api/agent/chat` + panel de chat en la UI
      ("agenda a Laura el viernes a las 3").
- [ ] Guardrails: confirmar antes de crear/borrar, validar fechas, límite de
      herramientas por turno, registro de cada llamada (tabla `agent_logs`) con
      tokens y costo estimado.
- [ ] Evaluaciones: set de 15–20 frases de prueba con resultado esperado
      (`tests/agent.eval.js`) y métrica de aciertos. El cliente del LLM debe
      poder simularse para que `npm test` y CI no llamen a la API real.
- [ ] Canal externo opcional: WhatsApp (Twilio sandbox o WhatsApp Cloud API) o
      correo entrante, para que el cliente confirme o reprograme su cita.
- [ ] Documentar en el README: arquitectura del agente, qué falló primero en las
      pruebas y cómo se resolvió.

### Fase 3 — SaaS

- [ ] Autenticación (varios asesores) y `advisor_id` en las tablas.
- [ ] Migrar a PostgreSQL con migraciones versionadas.
- [ ] Despliegue (Railway o Render) con variables de entorno y backups.
- [ ] Recordatorios por WhatsApp además de correo.
- [ ] Planes de suscripción (después de tener usuarios reales).

---

## 8. Cómo arrancar en un chat nuevo

Pega esto al iniciar (sirve igual en Codex o en Claude Code):

> Lee AGENTS.md completo, sobre todo §0. Verifica el estado con `git status`,
> `npm test` y `npm run lint`. Luego sigue con la siguiente tarea pendiente de
> §0 y dime qué encontraste antes de unir nada a `main`.
