/**
 * Inicio de sesión: se activa con AUTH_PASSWORD. Sin ella, la API es abierta.
 */
const h = require('./helpers'); // primero: base temporal
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const auth = require('../src/auth');

after(() => h.cleanup());
afterEach(async () => {
  delete process.env.AUTH_PASSWORD;
  delete process.env.SESSION_SECRET;
  auth._attempts.clear();
});

const enable = () => {
  process.env.AUTH_PASSWORD = 'clave-de-prueba';
  process.env.SESSION_SECRET = 'secreto-de-prueba';
};
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];

describe('sin AUTH_PASSWORD', () => {
  test('la API funciona sin iniciar sesión (uso local)', async () => {
    await request(app).get('/api/appointments').expect(200);
    const me = await request(app).get('/api/auth/me').expect(200);
    assert.deepEqual(me.body, { authEnabled: false, loggedIn: true });
  });
});

describe('con AUTH_PASSWORD', () => {
  test('sin sesión: 401 en datos; salud, login y archivos estáticos abiertos', async () => {
    enable();
    await request(app).get('/api/appointments').expect(401);
    await request(app).get('/api/settings').expect(401);
    await request(app).post('/api/agent/chat').send({}).expect(401);
    await request(app).get('/api/health').expect(200);
    await request(app).get('/login.html').expect(200);
  });

  test('contraseña incorrecta → 401; correcta → cookie httpOnly que abre la API', async () => {
    enable();
    await request(app).post('/api/auth/login').send({ password: 'otra' }).expect(401);
    const ok = await request(app)
      .post('/api/auth/login')
      .send({ password: 'clave-de-prueba' })
      .expect(200);
    const setCookie = ok.headers['set-cookie'][0];
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    await request(app).get('/api/appointments').set('Cookie', cookieOf(ok)).expect(200);
    const me = await request(app).get('/api/auth/me').set('Cookie', cookieOf(ok));
    assert.equal(me.body.loggedIn, true);
  });

  test('cookie alterada o vencida no sirve', async () => {
    enable();
    const cfg = auth.settings();
    const token = auth.createToken(cfg);
    const [exp, sig] = token.split('.');
    assert.equal(auth.validToken(`${Number(exp) + 1}.${sig}`, cfg), false);
    assert.equal(auth.validToken(auth.createToken(cfg, Date.now() - 31 * 86400000), cfg), false);
    await request(app)
      .get('/api/appointments')
      .set('Cookie', `visitas_session=${Number(exp) + 1}.${sig}`)
      .expect(401);
  });

  test('cerrar sesión borra la cookie', async () => {
    enable();
    const res = await request(app).post('/api/auth/logout').expect(200);
    assert.match(res.headers['set-cookie'][0], /Max-Age=0/);
  });

  test('bloquea después de 10 intentos fallidos', async () => {
    enable();
    for (let i = 0; i < 10; i++) {
      await request(app).post('/api/auth/login').send({ password: 'mala' }).expect(401);
    }
    await request(app).post('/api/auth/login').send({ password: 'clave-de-prueba' }).expect(429);
  });
});
