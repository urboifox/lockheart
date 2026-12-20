import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { WebSocketServer } from 'ws';
import { createApp } from './app';
import { createDb } from './db';
import { loadEnv } from './env';
import { createResendMailer, noMailer } from './mailer';
import { migrate } from './migrate';
import { startAnnouncing } from './open-later';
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

  const deps = {
    env,
    sql,
    storage: createStorage(env),
    pusher: env.PUSH_DISABLED ? new MemoryPusher() : createExpoPusher(sql, env.EXPO_ACCESS_TOKEN),
    mailer: env.RESEND_API_KEY ? createResendMailer(env.RESEND_API_KEY, env.EMAIL_FROM) : noMailer,
    limiter: new RateLimiter(!env.RATE_LIMIT_DISABLED),
  };
  const app = createApp(deps);
  const stopAnnouncing = startAnnouncing(deps);

  const live = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const server = serve({ fetch: app.fetch, websocket: { server: live }, port: env.PORT, hostname: '0.0.0.0' }, (info) => {
    console.log(`[lockheart] listening on :${info.port} (storage: ${env.STORAGE_DRIVER})`);
  });

  const shutdown = async () => {
    stopAnnouncing();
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
