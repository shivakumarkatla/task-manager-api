import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import User from '../src/models/User.js';
import { api, registerUser } from './helpers.js';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

const forgot = (email) => api().post('/api/auth/forgot-password').send({ email });
const reset = (token, password) =>
  api().put(`/api/auth/reset-password/${token}`).send({ password });
const login = (email, password) => api().post('/api/auth/login').send({ email, password });

const storedResetFields = (email) =>
  User.findOne({ email }).select('+resetPasswordToken +resetPasswordExpire');

beforeEach(async () => {
  await registerUser();
});

describe('POST /api/auth/forgot-password', () => {
  it.each(['test', 'production'])(
    'with NODE_ENV=%s, known and unknown emails get an identical response with no resetUrl',
    async (nodeEnv) => {
      vi.stubEnv('NODE_ENV', nodeEnv);

      const known = await forgot('asha@example.com');
      const unknown = await forgot('nobody@example.com');

      expect(known.status).toBe(200);
      expect(unknown.status).toBe(200);
      expect(known.body).toEqual(unknown.body);
      expect(known.body).toEqual({
        success: true,
        message: 'If an account exists with this email, a password reset link has been generated.',
      });

      // The token is still created for the real account, hashed, for 15 minutes.
      const user = await storedResetFields('asha@example.com');
      expect(user.resetPasswordToken).toMatch(/^[0-9a-f]{64}$/);
      const minutesLeft = (user.resetPasswordExpire.getTime() - Date.now()) / 60000;
      expect(minutesLeft).toBeGreaterThan(14);
      expect(minutesLeft).toBeLessThanOrEqual(15);
    }
  );

  it('with NODE_ENV=development, returns a resetUrl whose token matches the stored hash', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    const res = await forgot('asha@example.com');

    expect(res.status).toBe(200);
    expect(res.body.resetUrl).toMatch(/^http:\/\/localhost:5173\/reset-password\/[0-9a-f]{64}$/);
    const rawToken = res.body.resetUrl.split('/').pop();
    const user = await storedResetFields('asha@example.com');
    expect(user.resetPasswordToken).toBe(sha256(rawToken));
  });
});

describe('PUT /api/auth/reset-password/:token', () => {
  async function getResetToken() {
    vi.stubEnv('NODE_ENV', 'development');
    const res = await forgot('asha@example.com');
    vi.stubEnv('NODE_ENV', 'test');
    return res.body.resetUrl.split('/').pop();
  }

  it('resets the password once, and the token cannot be reused', async () => {
    const token = await getResetToken();

    const first = await reset(token, 'brand-new-pass');
    expect(first.status).toBe(200);
    expect(first.body.message).toBe(
      'Password reset successful. You can now log in with your new password.'
    );

    expect((await login('asha@example.com', 'secret123')).status).toBe(401);
    expect((await login('asha@example.com', 'brand-new-pass')).status).toBe(200);

    const user = await storedResetFields('asha@example.com');
    expect(user.resetPasswordToken).toBeUndefined();
    expect(user.resetPasswordExpire).toBeUndefined();

    const reused = await reset(token, 'another-pass');
    expect(reused.status).toBe(400);
    expect(reused.body.message).toBe('Invalid or expired password reset token');
    expect((await login('asha@example.com', 'brand-new-pass')).status).toBe(200);
  });

  it('rejects an expired token and keeps the old password', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    await User.updateOne(
      { email: 'asha@example.com' },
      { resetPasswordToken: sha256(rawToken), resetPasswordExpire: Date.now() - 1000 }
    );

    const res = await reset(rawToken, 'brand-new-pass');

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid or expired password reset token');
    expect((await login('asha@example.com', 'secret123')).status).toBe(200);
  });

  it('rejects an unknown token', async () => {
    const res = await reset(crypto.randomBytes(32).toString('hex'), 'brand-new-pass');
    expect(res.status).toBe(400);
  });
});
