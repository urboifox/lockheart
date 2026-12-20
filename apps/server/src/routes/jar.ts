import { JAR_SIZE, type Jar, type JarMemory, type JarPushData, type OpenedJar } from '@lockheart/shared';
import { Hono } from 'hono';
import type { Deps, HonoEnv } from '../context';
import { partnerPushTokens, requirePaired } from '../couples';
import { ApiError, rateLimit } from '../http';
import type { JarRooms } from '../jar-rooms';

const total = ({ sql }: Deps, coupleId: string) => sql`(
  (SELECT count(*) FROM messages WHERE couple_id = ${coupleId})
  + (SELECT count(*) FROM drawings WHERE couple_id = ${coupleId})
  + (SELECT count(*) FROM taps WHERE couple_id = ${coupleId})
)::int`;

export async function loadJar(deps: Deps, coupleId: string): Promise<Jar> {
  const [row] = await deps.sql<{ n: number; opened: number }[]>`
    SELECT ${total(deps, coupleId)} - jar_used AS n, jars_opened AS opened FROM couples WHERE id = ${coupleId}`;
  return { hearts: Math.max(0, Math.min(JAR_SIZE, row!.n)), opened: row!.opened };
}

/** Empties a full jar and picks an old memory; null if it isn't full. What didn't fit starts the next one. */
export async function openJar(deps: Deps, coupleId: string): Promise<OpenedJar | null> {
  const { sql } = deps;
  const opened = await sql`
    UPDATE couples SET jar_used = jar_used + ${JAR_SIZE}, jars_opened = jars_opened + 1
    WHERE id = ${coupleId} AND ${total(deps, coupleId)} - jar_used >= ${JAR_SIZE} RETURNING id`;
  if (!opened.length) return null;
  const [moment] = await sql<{ id: string }[]>`SELECT id FROM moments WHERE couple_id = ${coupleId} ORDER BY random() LIMIT 1`;
  const [drawing] = moment
    ? []
    : await sql<{ id: string }[]>`
        SELECT id FROM drawings WHERE couple_id = ${coupleId} AND deleted_at IS NULL AND (open_at IS NULL OR open_at <= now())
        ORDER BY random() LIMIT 1`;
  const memory: JarMemory | null = moment ? { kind: 'moment', id: moment.id } : drawing ? { kind: 'drawing', id: drawing.id } : null;
  return { ...(await loadJar(deps, coupleId)), memory };
}

/** The love jar: every message, drawing and heart tap is a heart in it. Full, you open it together (see JarRooms). */
export function jarRoutes(deps: Deps, rooms: JarRooms) {
  const app = new Hono<HonoEnv>();

  app.get('/jar', async (c) => {
    const { coupleId } = await requirePaired(deps, c.get('user'));
    return c.json(await loadJar(deps, coupleId));
  });

  // Apps from before you opened it together still ask for this.
  app.post('/jar/open', () => {
    throw new ApiError(409, 'jar_together');
  });

  app.post('/jar/call', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `jar-call:${user.id}`, 12, 60 * 60_000);
    const { coupleId, partner } = await requirePaired(deps, user);
    if (!rooms.isHere(coupleId, partner.id)) {
      const data: JarPushData = { type: 'jar' };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(
        tokens.map((to) => ({
          to,
          data,
          title: `${user.display_name ?? user.username} wants to open the love jar with you`,
          body: 'It’s full! Come, you can only open it together',
          channelId: 'default',
          priority: 'high' as const,
          // Nobody is waiting anymore after that.
          ttl: 60 * 10,
        })),
      );
    }
    return c.json({ ok: true });
  });

  return app;
}
