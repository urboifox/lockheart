import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import type { Deps, HonoEnv } from './context';
import { authRoutes } from './routes/auth';
import { drawingRoutes } from './routes/drawings';
import { meRoutes } from './routes/me';

export function createApp(deps: Deps) {
  const app = new Hono<HonoEnv>();

  if (deps.env.NODE_ENV !== 'test') app.use('*', logger());

  app.get('/health', async (c) => {
    try {
      await deps.sql`SELECT 1`;
      return c.json({ ok: true, storage: deps.storage.driver });
    } catch {
      return c.json({ ok: false }, 503);
    }
  });

  app.route('/auth', authRoutes(deps));
  app.route('/', drawingRoutes(deps));
  app.route('/', meRoutes(deps));

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error('[error]', err);
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
