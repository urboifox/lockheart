import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import type { Deps, HonoEnv } from './context';
import { requireAuth } from './http';
import { authRoutes } from './routes/auth';
import { drawingRoutes } from './routes/drawings';
import { ChatRooms } from './chat-rooms';
import { JarRooms } from './jar-rooms';
import { jarRoutes, openJar } from './routes/jar';
import { keyRoutes } from './routes/keys';
import { kissRoutes } from './routes/kiss';
import { meRoutes } from './routes/me';
import { moveRoutes } from './routes/move';
import { questionRoutes } from './routes/question';
import { togetherRoutes } from './routes/together';
import { pageRoutes } from './pages';
import { Receipts } from './receipts';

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
  app.route('/', pageRoutes(deps.env.PLAY_STORE_URL));

  const chatRooms = new ChatRooms(deps.sql);
  const receipts = new Receipts(deps.sql, chatRooms);
  // From the phone's push receiver, which has no session: the code is all it needs.
  app.post('/arrived/:code', async (c) => ((await receipts.take(c.req.param('code'))) ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404)));

  // Everything else needs a session (checked once per request).
  const authed = new Hono<HonoEnv>();
  authed.use('*', requireAuth(deps));
  authed.route('/', drawingRoutes(deps));
  authed.route('/', meRoutes(deps));
  authed.route('/', keyRoutes(deps));
  authed.route('/', moveRoutes(deps));
  authed.route('/', togetherRoutes(deps, chatRooms, receipts));
  authed.route('/', questionRoutes(deps));
  const jarRooms = new JarRooms((coupleId) => openJar(deps, coupleId));
  authed.route('/', kissRoutes(deps, jarRooms, chatRooms));
  authed.route('/', jarRoutes(deps, jarRooms));
  app.route('/', authed);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error('[error]', err);
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
