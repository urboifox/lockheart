import { join } from 'node:path';
import postgres from 'postgres';
import { createDb } from '../src/db';
import { migrate } from '../src/migrate';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://lockheart:lockheart@localhost:5433/lockheart_test';

/** Recreates the test database (on the docker compose Postgres) and runs migrations. */
export default async function setup() {
  const url = new URL(TEST_DB_URL);
  const dbName = url.pathname.slice(1);
  const adminUrl = new URL(TEST_DB_URL);
  adminUrl.pathname = '/postgres';
  const admin = postgres(adminUrl.toString(), { onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE "${dbName}"`);
  } catch (err) {
    throw new Error(
      `Could not reach the test Postgres at ${adminUrl.host}. Start it with "docker compose up -d db". (${err})`,
    );
  } finally {
    await admin.end();
  }
  const sql = createDb(TEST_DB_URL);
  await migrate(sql, join(import.meta.dirname, '..', 'migrations'), () => {});
  await sql.end();
}
