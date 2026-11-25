# InmoCitas CRM 🏠

CRM **100 % local** para que un asesor inmobiliario gestione sus citas con clientes,
reciba **recordatorios automáticos por correo** y mantenga un **historial permanente**.

Sin servidores externos. Sin base de datos en la nube. Todo vive en tu computador en un
archivo SQLite. Los datos **no se borran al cerrar**: solo tú eliminas citas.

![stack](https://img.shields.io/badge/Node.js-Express-1c2b4a) ![db](https://img.shields.io/badge/SQLite-local-16a34a) ![ui](https://img.shields.io/badge/UI-Tailwind%20CSS-2f6df6)

![Dashboard](docs/capturas/dashboard.png)

| Calendario (vista mes)                      | Modo oscuro                                   |
| ------------------------------------------- | --------------------------------------------- |
| ![Calendario](docs/capturas/calendario.png) | ![Modo oscuro](docs/capturas/modo-oscuro.png) |

<sub>Capturas con los datos de demostración incluidos (nombres y correos ficticios).</sub>

---

## ✨ Qué incluye

- **Dashboard** con saludo, fecha, tarjetas resumen (hoy, próximas, pendientes, completadas).
- **Calendario** visual con vistas **día / semana / mes** y citas con color por estado.
- **Lista de citas** con buscador, filtros por estado y acciones rápidas.
- **Crear / editar / eliminar / completar** citas y marcar el cliente como contactado.
- **Recordatorios automáticos por correo**: 24 h, 2 h y 30 min antes, más alerta de
  _“llamar al cliente”_ si no se marcó como contactado.
- **Configuración de Gmail SMTP** guardada localmente.
- **Respaldo y restauración** (exportar / importar JSON).
- **Modo claro y oscuro**, diseño responsive tipo SaaS profesional.

---

## 🚀 Instalación y uso

### Requisito único

[Node.js 20 o superior](https://nodejs.org) instalado.

### Opción A — Doble clic (lo más fácil)

- **Windows:** doble clic en **`start.bat`**
- **macOS / Linux:** doble clic en **`start.sh`** (o en terminal: `./start.sh`)

La primera vez instala dependencias automáticamente, crea la base de datos, arranca el
servidor y **abre el navegador** en `http://localhost:3000`.

### Opción B — Con un comando

```bash
npm install      # solo la primera vez
npm start
```

Para detener: cierra la ventana de la terminal (o `Ctrl + C`).

---

## 📧 Configurar el correo (Gmail)

Los recordatorios usan tu cuenta de Gmail mediante una **contraseña de aplicación**
(no tu contraseña normal):

1. Activa la verificación en dos pasos en tu cuenta de Google.
2. Entra a **https://myaccount.google.com/apppasswords** y genera una contraseña de 16 caracteres.
3. En la app: **Configuración → Correo (Gmail SMTP)**, ingresa tu correo y esa contraseña.
4. Pulsa **Enviar correo de prueba** para verificar.

> Si no configuras el correo, la app funciona igual: solo no se envían los avisos.

---

## 💾 Datos y respaldos

- La base de datos vive en **`data/inmocitas.db`**. Es un archivo: puedes copiarlo para respaldar.
- Para pruebas puedes usar otra carpeta sin tocar la base real:
  `INMOCITAS_DATA_DIR=/tmp/inmocitas-test PORT=3999 NO_OPEN=1 node server.js`
- Desde **Configuración → Respaldo** puedes **Exportar** (descarga un `.json`) e **Importar**.
- Al importar puedes **reemplazar** todo o **agregar** a lo existente.

---

## 🗂️ Estructura del proyecto

```
real-estate-crm/
├── server.js              # Arranque: listen + scheduler + abre el navegador
├── eslint.config.js       # ESLint (formato con Prettier: .prettierrc.json)
├── .github/workflows/     # CI: lint + tests en cada push
├── tests/                 # node:test + supertest
├── start.bat / start.sh   # Lanzadores de doble clic
├── package.json
├── README.md
├── docs/capturas/         # Capturas del README
├── data/                  # Base de datos SQLite (se crea sola)
│   └── inmocitas.db
├── src/
│   ├── app.js             # App de Express (rutas, estáticos) sin listen
│   ├── db.js              # SQLite: esquema + semilla inicial
│   ├── mailer.js          # Nodemailer + Gmail SMTP
│   ├── scheduler.js       # Recordatorios automáticos (node-cron)
│   ├── validation.js      # Validación de los datos de una cita
│   ├── services/
│   │   └── appointments.js  # Operaciones de citas y búsqueda de clientes
│   └── routes/
│       ├── appointments.js  # CRUD de citas
│       ├── settings.js      # Configuración y prueba de correo
│       └── backup.js        # Exportar / importar
└── public/                # Frontend (HTML + CSS + JS + Tailwind)
    ├── index.html
    ├── css/styles.css     # Sistema de diseño (tokens, componentes)
    └── js/
        ├── api.js         # Cliente REST (+ modo demo sin backend)
        ├── ui.js          # Toasts, modales, tema, formato
        └── app.js         # Vistas y lógica de la SPA
```

---

## 🔌 API REST (referencia rápida)

| Método    | Ruta                              | Descripción                  |
| --------- | --------------------------------- | ---------------------------- |
| GET       | `/api/appointments`               | Listar citas                 |
| POST      | `/api/appointments`               | Crear cita (+ notificación)  |
| PUT       | `/api/appointments/:id`           | Editar cita                  |
| PATCH     | `/api/appointments/:id/complete`  | Completar                    |
| PATCH     | `/api/appointments/:id/contacted` | Marcar contactado            |
| DELETE    | `/api/appointments/:id`           | Eliminar                     |
| GET / PUT | `/api/settings`                   | Leer / guardar configuración |
| POST      | `/api/settings/test`              | Enviar correo de prueba      |
| GET       | `/api/backup/export`              | Descargar respaldo           |
| POST      | `/api/backup/import`              | Restaurar respaldo           |

**Validación.** `POST` y `PUT` de citas responden `400` con
`{ "error": "mensaje legible", "errors": { "campo": "mensaje" } }` si:

- falta el cliente, la fecha o la hora (en `PUT` solo se validan los campos enviados);
- la fecha no es `AAAA-MM-DD` o no existe en el calendario (ej. `2026-02-31`);
- la hora no es `HH:MM` en 24 h (se acepta `9:05` y se guarda como `09:05`);
- el correo no tiene formato válido, el teléfono tiene menos de 7 dígitos,
  el estado no es `pendiente|confirmada|completada|cancelada`
  o `contacted` no es verdadero/falso;
- algún texto supera su largo máximo (cliente 120, dirección 200, notas 2000).

Al importar un respaldo se validan todas las citas: en modo **agregar** se
omiten las inválidas (la respuesta trae `skipped` e `invalid`); en modo
**reemplazar** se rechaza el archivo completo y no se borra nada.
Un cuerpo que no es JSON válido devuelve `400` con mensaje en JSON.

---

## 🧪 Desarrollo y calidad

```bash
npm test          # node:test + supertest (base SQLite temporal, sin enviar correos)
npm run lint      # ESLint + Prettier (--check)
npm run format    # aplica Prettier y las correcciones automáticas de ESLint
```

- **Tests** en `tests/`: validación, CRUD de citas, reinicio de avisos al
  reprogramar, respaldo, configuración, mailer y `scheduler.tick()` con
  **reloj simulado** (`mock.timers`) y envío de correo simulado.
- Cada archivo de pruebas crea su propia base en una carpeta temporal
  (`INMOCITAS_DATA_DIR`), nunca toca `data/inmocitas.db`.
- **GitHub Actions** (`.github/workflows/ci.yml`) corre lint y tests en
  Node 20, 22 y 24 en cada push y pull request.
- `src/app.js` exporta la app de Express sin `listen`; `server.js` solo la
  pone a escuchar, inicia el scheduler y abre el navegador.

Para desarrollar (tests y lint) se necesita Node.js 20 o superior.

---

## 🛠️ Tecnologías

Frontend: HTML5 · CSS3 · JavaScript puro · Tailwind CSS ·
Backend: Node.js · Express · Base de datos: SQLite (better-sqlite3) ·
Correos: Nodemailer + Gmail SMTP · Tareas: node-cron.

## 📄 Licencia

MIT — úsalo y modifícalo libremente.
