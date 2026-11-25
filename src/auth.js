/**
 * auth.js — Inicio de sesión con una contraseña compartida (sin dependencias).
 *
 * Se activa solo si existe AUTH_PASSWORD. En local, sin esa variable, la app
 * funciona como siempre (sin login).
 *
 *   AUTH_PASSWORD   contraseña de acceso (obligatoria para activar el login)
 *   SESSION_SECRET  clave para firmar la cookie (si falta, se genera una al
 *                   arrancar y las sesiones se pierden al reiniciar)
 *   SESSION_DAYS    duración de la sesión (por defecto 30 días)
 *
 * La sesión es una cookie httpOnly firmada con HMAC-SHA256: "expira.firma".
 */
const crypto = require('crypto');

const COOKIE = 'visitas_session';
const MAX_ATTEMPTS = 10; // intentos fallidos por IP…
const WINDOW_MS = 15 * 60 * 1000; // …cada 15 minutos

const randomSecret = crypto.randomBytes(32).toString('hex');

function settings(env = process.env) {
  return {
    enabled: !!env.AUTH_PASSWORD,
    password: env.AUTH_PASSWORD || '',
    secret: env.SESSION_SECRET || randomSecret,
    days: Number(env.SESSION_DAYS) || 30,
  };
}

const sign = (value, secret) =>
  crypto.createHmac('sha256', secret).update(value).digest('base64url');

/** Compara en tiempo constante (sin filtrar la longitud). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function createToken(cfg, now = Date.now()) {
  const expires = String(now + cfg.days * 24 * 60 * 60 * 1000);
  return `${expires}.${sign(expires, cfg.secret)}`;
}

function validToken(token, cfg, now = Date.now()) {
  const [expires, sig] = String(token || '').split('.');
  if (!expires || !sig || !/^\d+$/.test(expires)) return false;
  if (!safeEqual(sig, sign(expires, cfg.secret))) return false;
  return Number(expires) > now;
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      return decodeURIComponent(part.slice(i + 1).trim());
    }
  }
  return '';
}

function setCookie(req, res, value, maxAgeSeconds) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`
  );
}

const isLoggedIn = (req, cfg = settings()) =>
  !cfg.enabled || validToken(readCookie(req, COOKIE), cfg);

/* --------------------------- Límite de intentos ------------------------- */
const attempts = new Map(); // ip → { count, since }

function tooManyAttempts(ip, now = Date.now()) {
  const a = attempts.get(ip);
  if (!a || now - a.since > WINDOW_MS) return false;
  return a.count >= MAX_ATTEMPTS;
}
function registerFailure(ip, now = Date.now()) {
  const a = attempts.get(ip);
  if (!a || now - a.since > WINDOW_MS) attempts.set(ip, { count: 1, since: now });
  else a.count++;
}

/* -------------------------------- Rutas --------------------------------- */
function router(express) {
  const r = express.Router();

  r.get('/me', (req, res) => {
    const cfg = settings();
    res.json({ authEnabled: cfg.enabled, loggedIn: isLoggedIn(req, cfg) });
  });

  r.post('/login', (req, res) => {
    const cfg = settings();
    if (!cfg.enabled) return res.json({ ok: true, authEnabled: false });
    const ip = req.ip || 'desconocida';
    if (tooManyAttempts(ip)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
    }
    if (!safeEqual(req.body?.password ?? '', cfg.password)) {
      registerFailure(ip);
      return res.status(401).json({ error: 'Contraseña incorrecta.' });
    }
    attempts.delete(ip);
    setCookie(req, res, createToken(cfg), cfg.days * 24 * 60 * 60);
    res.json({ ok: true });
  });

  r.post('/logout', (req, res) => {
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  return r;
}

/** Middleware: exige sesión en /api/* salvo salud y autenticación. */
function requireAuth(req, res, next) {
  if (req.path === '/health' || req.path.startsWith('/auth/')) return next();
  if (isLoggedIn(req)) return next();
  res.status(401).json({ error: 'Inicia sesión para continuar.' });
}

module.exports = { router, requireAuth, createToken, validToken, settings, _attempts: attempts };
