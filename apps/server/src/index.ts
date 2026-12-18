import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb } from './db';
import { loadEnv } from './env';
import { createSmtpMailer } from './mail';
import { migrate } from './migrate';
import { createExpoPusher, MemoryPusher } from './push';
import { RateLimiter } from './rateLimit';
import { createStorage } from './storage';

const here = dirname(fileURLToPath(import.meta.url));
// src/ in dev, dist/ in production: migrations live next to both, one level up.
const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? join(here, '..', 'migrations');

async function main() {
  const env = loadEnv();
  const sql = createDb(env.DATABASE_URL);
  await migrate(sql, MIGRATIONS_DIR);

  const app = createApp({
    env,
    sql,
    storage: createStorage(env),
    mailer: createSmtpMailer(env),
    pusher: env.PUSH_DISABLED ? new MemoryPusher() : createExpoPusher(sql, env.EXPO_ACCESS_TOKEN),
    limiter: new RateLimiter(!env.RATE_LIMIT_DISABLED),
  });

  const server = serve({ fetch: app.fetch, port: env.PORT, hostname: '0.0.0.0' }, (info) => {
    console.log(`[lockheart] listening on :${info.port} (storage: ${env.STORAGE_DRIVER})`);
  });

  const shutdown = async () => {
    server.close();
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
