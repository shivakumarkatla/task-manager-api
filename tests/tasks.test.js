import { beforeEach, describe, expect, it } from 'vitest';
import Task from '../src/models/Task.js';
import { api, auth, registerUser } from './helpers.js';

let owner;

beforeEach(async () => {
  owner = await registerUser();
});

const createTask = (token, body) =>
  api().post('/api/tasks').set(auth(token)).send(body);

describe('tasks for the logged-in user', () => {
  it('requires a token', async () => {
    const res = await api().get('/api/tasks');
    expect(res.status).toBe(401);
  });

  it('creates a task owned by the caller, even if the body names another user', async () => {
    const other = await registerUser({ name: 'Ben', email: 'ben@example.com' });

    const res = await createTask(owner.token, {
      title: 'Write report',
      description: 'Quarterly numbers',
      user: other.id,
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: 'Write report',
      description: 'Quarterly numbers',
      status: 'pending',
      priority: 'medium',
      user: owner.id,
    });
  });

  it('lists only the caller\'s tasks', async () => {
    const other = await registerUser({ name: 'Ben', email: 'ben@example.com' });
    await createTask(owner.token, { title: 'Mine 1' });
    await createTask(owner.token, { title: 'Mine 2' });
    await createTask(other.token, { title: 'Not mine' });

    const res = await api().get('/api/tasks').set(auth(owner.token));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.data.map((t) => t.title).sort()).toEqual(['Mine 1', 'Mine 2']);
  });

  it('gets, updates and deletes the caller\'s own task', async () => {
    const created = await createTask(owner.token, { title: 'Plan sprint', description: 'Keep me' });
    const id = created.body.data._id;

    const got = await api().get(`/api/tasks/${id}`).set(auth(owner.token));
    expect(got.status).toBe(200);
    expect(got.body.data.title).toBe('Plan sprint');

    // Partial update: only status is sent, other fields are kept.
    const updated = await api()
      .put(`/api/tasks/${id}`)
      .set(auth(owner.token))
      .send({ status: 'completed' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      title: 'Plan sprint',
      description: 'Keep me',
      status: 'completed',
    });

    const deleted = await api().delete(`/api/tasks/${id}`).set(auth(owner.token));
    expect(deleted.status).toBe(204);
    expect(await Task.findById(id)).toBeNull();

    const gone = await api().get(`/api/tasks/${id}`).set(auth(owner.token));
    expect(gone.status).toBe(404);
  });
});

describe('a second user is blocked from the first user\'s task', () => {
  it('cannot read, update or delete it', async () => {
    const intruder = await registerUser({ name: 'Eve', email: 'eve@example.com' });
    const created = await createTask(owner.token, { title: 'Private', status: 'pending' });
    const id = created.body.data._id;

    const read = await api().get(`/api/tasks/${id}`).set(auth(intruder.token));
    const update = await api()
      .put(`/api/tasks/${id}`)
      .set(auth(intruder.token))
      .send({ title: 'Hacked', status: 'completed' });
    const remove = await api().delete(`/api/tasks/${id}`).set(auth(intruder.token));

    for (const res of [read, update, remove]) {
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Task not found');
    }

    const list = await api().get('/api/tasks').set(auth(intruder.token));
    expect(list.body.total).toBe(0);

    const stillThere = await Task.findById(id);
    expect(stillThere).not.toBeNull();
    expect(stillThere.title).toBe('Private');
    expect(stillThere.status).toBe('pending');
  });
});
