# CLAUDE.md — InmoCitas CRM

Guía para Claude Code en este repositorio. Léela completa antes de tocar código.
Idioma del proyecto: **español** (UI, comentarios, commits, mensajes al usuario).

---

## 1. Qué es

CRM **local** para que un asesor inmobiliario gestione citas con clientes:
dashboard, calendario (día/semana/mes), lista con filtros, clientes, recordatorios
automáticos por correo (24 h, 2 h, 30 min) y alerta de "llamar al cliente".
Datos en un archivo SQLite que nunca se borra solo.

Dueño: Nicolás Medina (estudiante de Ingeniería de Software, busca empleo junior).
Este proyecto es **pieza de portafolio**: cada mejora debe poder mostrarse en una
entrevista (código limpio, README al día, capturas, demo funcionando).

---

## 2. ⚠️ Estado actual — leer primero

1. ~~Bug: `PUT /api/appointments/:id` no reiniciaba las banderas de aviso al
   reprogramar.~~ Resuelto: si cambian `date` o `time`, `reminder_24`,
   `reminder_2`, `reminder_30` y `call_alert` vuelven a 0.
2. **Repositorio git** inicializado (rama `main`, primer commit con el estado
   restaurado). Trabajar por ramas. No subir `data/*.db` (ya está en `.gitignore`).
   Remoto: `git@github.com:Medina2603/inmocitas-crm.git` (privado).
3. `bzsnapshot_2026-10-22-*.zip` en la carpeta padre **no es de este proyecto**
   (son backups de PostgreSQL de otro cliente). No tocarlo.
4. `data/inmocitas.db` puede tener **datos reales** de clientes y la contraseña
   de aplicación de Gmail en la tabla `settings`. No imprimir su contenido en el
   chat ni copiarlo a fixtures, tests o commits. Para pruebas usar
   `INMOCITAS_DATA_DIR=<tmp> PORT=3999 NO_OPEN=1` (ver §4 y §6).

---

## 3. Stack

| Capa | Tecnología |
|---|---|
| Backend | Node.js ≥ 18, Express 4 (CommonJS, `require`) |
| Base de datos | SQLite vía `better-sqlite3` (síncrono), modo WAL, `data/inmocitas.db` |
| Correo | Nodemailer + Gmail SMTP (contraseña de aplicación) |
| Tareas | `node-cron`, cada minuto |
| Frontend | SPA en HTML + JavaScript puro + Tailwind por CDN + `public/css/styles.css` (tokens propios), modo oscuro con clase `dark` |
| Arranque | `start.sh` / `start.bat` (instala deps si faltan y abre el navegador) |

Sin build, sin TypeScript, sin framework de frontend. Mantenerlo así salvo que se
decida migrar explícitamente (ver roadmap).

---

## 4. Comandos

```bash
npm install                 # primera vez
npm start                   # http://localhost:3000 y abre el navegador
INMOCITAS_DATA_DIR=/tmp/inmocitas-test PORT=3999 NO_OPEN=1 node server.js   # pruebas: base temporal, sin navegador
curl -s http://localhost:3999/api/health
```

```bash
npm test                    # node:test + supertest, base temporal y correo simulado
npm run lint                # ESLint + prettier --check (lo mismo que corre CI)
npm run format              # aplica Prettier + eslint --fix
```

Para verificar un cambio: `npm test` y `npm run lint` en verde, levantar en 3999
con base temporal, probar con `curl` y revisar la UI en el navegador.

---

## 5. Arquitectura

```
server.js            app.listen(), scheduler.start() y abre navegador (salvo NO_OPEN=1)
src/app.js           Express sin listen: estáticos /public, API /api/*, JSON inválido → 400, fallback SPA
src/db.js            Abre SQLite (carpeta `data/` o `INMOCITAS_DATA_DIR`), crea esquema, settings por defecto y semilla demo (solo si la tabla está vacía)
src/mailer.js        getSettings(), sendMail(), plantillas HTML, .ics, notifyNewAppointment,
                     sendClientConfirmation, sendReminder, sendCallAlert, verify
src/validation.js    validateAppointment(body, {partial}) → { ok, errors, values } y badRequest(res, errors)
src/scheduler.js     tick() cada minuto: ventanas 24h/2h/30min (±6 min) y alerta de llamada a 26h
src/routes/*.js      appointments (CRUD + complete/contacted), settings (+ prueba SMTP), backup (export/import JSON)
public/index.html    Shell de la SPA (sidebar, topbar, modales)
public/js/api.js     Cliente REST (+ modo demo sin backend)
public/js/ui.js      Toasts, modales, tema, formato
public/js/app.js     Vistas y lógica (dashboard, calendario, citas, clientes, recordatorios, config)
tests/               *.test.js con node:test; helpers.js crea la base temporal (requerirlo primero)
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

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/health` | Salud |
| GET/POST | `/api/appointments` | Listar / crear (+ notificación) |
| PUT/DELETE | `/api/appointments/:id` | Editar / eliminar |
| PATCH | `/api/appointments/:id/complete` | Completar |
| PATCH | `/api/appointments/:id/contacted` | Marcar contactado |
| GET/PUT | `/api/settings` | Leer / guardar config |
| POST | `/api/settings/test` | Correo de prueba |
| GET | `/api/backup/export` | Exportar JSON |
| POST | `/api/backup/import` | Importar (reemplazar o agregar) |

---

## 6. Reglas para Claude

- **Leer antes de editar** y cambios mínimos: no reescribir archivos completos si
  basta con editar una función.
- **No inventar archivos ni endpoints** en el README: si cambias la estructura,
  actualiza README y esta guía en el mismo cambio.
- **Validar siempre con `src/validation.js`** cualquier dato de cita que entre por
  la API (incluido el futuro agente de IA): nunca insertar `req.body` directo.
- **SQL siempre con parámetros** (`db.prepare(...).run(?)`). La única
  interpolación permitida es el nombre de columna en `scheduler.js`, que viene de
  la lista fija `WINDOWS`.
- `mailer.sendMail` nunca debe lanzar: devuelve `{ ok, message }`. Mantener ese
  contrato en funciones nuevas de correo.
- Las banderas `reminder_*` y `call_alert` evitan envíos duplicados: si cambias
  fecha u hora de una cita, **reiniciarlas a 0** (revisar que `PUT` lo haga).
- Nada de credenciales en código, logs ni commits. `smtp_pass` vive solo en la
  base local; `GET /api/settings` ya lo devuelve como `********` y `PUT` ignora
  ese valor: mantener ese comportamiento.
- Para pruebas: arrancar con `INMOCITAS_DATA_DIR=<carpeta temporal>` (se crea
  con esquema y semilla demo); **no** usar ni modificar `data/inmocitas.db` real.
- No enviar correos reales durante pruebas: dejar `smtp_user`/`smtp_pass` vacíos
  o usar un transporte de prueba (`nodemailer.createTestAccount()` / Ethereal).
- UI en español de Colombia, formato 12 h en textos al usuario, 24 h en datos.
- Todo cambio de lógica va con su test en `tests/`. Los tests deben requerir
  `tests/helpers.js` antes que cualquier módulo de `src/` y simular el mailer.
- Antes de decir "listo": `npm test` y `npm run lint` en verde, levantar el
  servidor, probar con `curl` y abrir la UI.

---

## 7. Roadmap para potenciarlo (en orden sugerido)

Cada punto es una tarea de una sesión. Marcar con `[x]` al terminar.

### Fase 0 — Base sana
- [x] Verificar que todo arranca (puerto 3999, sin tocar la base real).
- [x] `git init` + `.gitignore` revisado + primer commit + subir a GitHub
      (`github.com/Medina2603`) con README y capturas (`docs/capturas/`).
- [x] Reiniciar banderas de recordatorio al reprogramar una cita (bug §2.1).
- [x] Validación de entrada en la API (`src/validation.js`): `POST`/`PUT` de citas
      e importación de respaldos → 400 con `{ error, errors }`. Reglas en el README.

### Fase 1 — Calidad (sube puntos en entrevistas)
- [x] Tests con `node:test` + `supertest`: CRUD de citas y `scheduler.tick()` con reloj simulado.
- [x] ESLint + Prettier y script `npm run lint`.
- [x] GitHub Actions: instalar, lint y tests en cada push.
- [x] Separar `app` de `listen` en `server.js` para poder testear.

### Fase 2 — Agente de IA (objetivo de portafolio)
Meta: poder responder con verdad "sí, puse en producción un agente con LLM y
tool calling" en postulaciones (Hiria AI, FullStack, etc.).
- [ ] Módulo `src/agent/` con un LLM (Claude u OpenAI) y **tool calling** sobre
      funciones propias: `listar_citas`, `crear_cita`, `reprogramar_cita`,
      `marcar_contactado`, `buscar_cliente`. Las herramientas llaman a la capa de
      datos, nunca SQL generado por el modelo.
- [ ] Endpoint `POST /api/agent/chat` + panel de chat en la UI
      ("agenda a Laura el viernes a las 3").
- [ ] Guardrails: confirmar antes de crear/borrar, validar fechas, límite de
      herramientas por turno, registro de cada llamada (tabla `agent_logs`) con
      tokens y costo estimado.
- [ ] Evaluaciones: set de 15–20 frases de prueba con resultado esperado
      (`tests/agent.eval.js`) y métrica de aciertos.
- [ ] Canal externo opcional: WhatsApp (Twilio sandbox o WhatsApp Cloud API) o
      correo entrante, para que el cliente confirme o reprograme su cita.
- [ ] Documentar en el README: arquitectura del agente, qué falló primero en las
      pruebas y cómo se resolvió (sirve tal cual para formularios de empleo).

### Fase 3 — SaaS
- [ ] Autenticación (varios asesores) y `advisor_id` en las tablas.
- [ ] Migrar a PostgreSQL con migraciones versionadas.
- [ ] Despliegue (Railway o Render) con variables de entorno y backups.
- [ ] Recordatorios por WhatsApp además de correo.
- [ ] Planes de suscripción (después de tener usuarios reales).

---

## 8. Cómo arrancar en un chat nuevo

Pega esto al iniciar:

> Lee CLAUDE.md. Empieza por la Fase 0: verifica que la app arranque en el puerto
> 3999 sin abrir el navegador y sin tocar `data/inmocitas.db`, inicializa git con
> un primer commit y arregla el bug de §2.1. Dime qué encontraste antes de seguir
> con el siguiente punto.
