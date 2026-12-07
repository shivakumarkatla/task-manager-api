import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll } from 'vitest';

// Tests must never touch a real database.
delete process.env.MONGO_URI;

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { host } = mongoose.connection;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to run tests against non-local database host: ${host}`);
  }

  // Build indexes (such as the unique email index) before tests run.
  await mongoose.connection.syncIndexes();
});

afterEach(async () => {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});
