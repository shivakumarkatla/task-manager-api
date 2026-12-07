import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import User from '../src/models/User.js';
import { api, auth, registerUser } from './helpers.js';

describe('POST /api/auth/register', () => {
  it('creates the user, returns a token and never returns or stores the plain password', async () => {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: '  Asha  ', email: 'Asha@Example.com', password: 'secret123' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(Object.keys(res.body.data).sort()).toEqual(['_id', 'email', 'name', 'token']);
    expect(res.body.data).toMatchObject({ name: 'Asha', email: 'asha@example.com' });
    expect(JSON.stringify(res.body)).not.toContain('secret123');

    const stored = await User.findById(res.body.data._id).select('+password');
    expect(stored.password).not.toBe('secret123');
    expect(stored.password).toMatch(/^\$2[aby]\$10\$/);
  });

  it('rejects a duplicate email and missing fields with 400', async () => {
    await registerUser();

    const duplicate = await api()
      .post('/api/auth/register')
      .send({ name: 'Other', email: 'ASHA@example.com', password: 'secret123' });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toBe('User with this email already exists');

    const missing = await api().post('/api/auth/register').send({ email: 'x@example.com' });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe('Please provide name, email, and password');
  });
});

describe('POST /api/auth/login', () => {
  it('rejects a wrong password and an unknown email with the same 401', async () => {
    await registerUser();

    const wrongPassword = await api()
      .post('/api/auth/login')
      .send({ email: 'asha@example.com', password: 'not-the-password' });
    const unknownEmail = await api()
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'secret123' });

    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Invalid email or password');
      expect(res.body.data).toBeUndefined();
    }
  });

  it('logs in with the right credentials and returns a working token', async () => {
    const { id } = await registerUser();

    const res = await api()
      .post('/api/auth/login')
      .send({ email: '  ASHA@example.com ', password: 'secret123' });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data).sort()).toEqual(['_id', 'email', 'name', 'token']);
    expect(res.body.data._id).toBe(id);

    const me = await api().get('/api/auth/me').set(auth(res.body.data.token));
    expect(me.status).toBe(200);
  });
});

describe('GET /api/auth/me', () => {
  it('returns 401 without a token', async () => {
    const res = await api().get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Not authorized, no token provided');
  });

  it('returns 401 for an invalid or expired token', async () => {
    const { id } = await registerUser();
    const expired = jwt.sign(
      { id, exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET
    );
    const wrongSecret = jwt.sign({ id }, 'some-other-secret');

    for (const token of ['not-a-jwt', expired, wrongSecret]) {
      const res = await api().get('/api/auth/me').set(auth(token));
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Not authorized, invalid or expired token');
    }
  });

  it('returns the current user without the password', async () => {
    const { id, token } = await registerUser();

    const res = await api().get('/api/auth/me').set(auth(token));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ _id: id, name: 'Asha', email: 'asha@example.com' });
  });
});

// KNOWN FAILING (documented; app code intentionally not changed yet).
// The auth controllers never check that email and password are strings
// (src/controllers/authController.js lines 21, 62, 65, 108). Current results:
//   - five cases return 500: .toLowerCase() on a non-string email throws a
//     TypeError, and bcrypt.compare() throws on a numeric password;
//   - "register: password is a number" returns 201: Mongoose silently
//     converts the number to a string and creates the account.
// Remove this note once the controllers validate input types.
describe('non-string email or password returns a clear 400, not a 500', () => {
  it.each([
    ['login', 'email is an object', { email: { $gt: '' }, password: 'secret123' }],
    ['login', 'email is a number', { email: 12345, password: 'secret123' }],
    ['login', 'password is a number', { email: 'asha@example.com', password: 12345678 }],
    ['register', 'email is a number', { name: 'Asha', email: 12345, password: 'secret123' }],
    ['register', 'password is a number', { name: 'Asha', email: 'num@example.com', password: 12345678 }],
    ['forgot-password', 'email is an object', { email: { $ne: null } }],
  ])('%s: %s', async (route, _case, body) => {
    await registerUser();

    const res = await api().post(`/api/auth/${route}`).send(body);

    expect(res.status).toBe(400);
    expect(typeof res.body.message).toBe('string');
  });
});
