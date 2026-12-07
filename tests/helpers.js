import request from 'supertest';
import app from '../src/app.js';

export const api = () => request(app);

// Registers a user and returns their id and JWT.
export async function registerUser({
  name = 'Asha',
  email = 'asha@example.com',
  password = 'secret123',
} = {}) {
  const res = await api().post('/api/auth/register').send({ name, email, password });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { id: res.body.data._id, token: res.body.data.token, email, password };
}

export const auth = (token) => ({ Authorization: `Bearer ${token}` });
