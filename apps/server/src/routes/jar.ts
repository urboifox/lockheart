import { JAR_SIZE, type Jar, type JarMemory, type MomentPushData, type OpenedPushData } from '@lockheart/shared';
import { Hono } from 'hono';
import type { Deps, HonoEnv } from '../context';
import { partnerPushTokens, requirePaired } from '../couples';
import { ApiError } from '../http';

/** The love jar: every message, drawing and heart tap is a heart in it. Full, it opens with an old memory. */
export function jarRoutes(deps: Deps) {
  const { sql } = deps;
  const app = new Hono<HonoEnv>();

  const total = (coupleId: string) => sql`(
    (SELECT count(*) FROM messages WHERE couple_id = ${coupleId})
    + (SELECT count(*) FROM drawings WHERE couple_id = ${coupleId})
    + (SELECT count(*) FROM taps WHERE couple_id = ${coupleId})
  )::int`;

  async function load(coupleId: string): Promise<Jar> {
    const [row] = await sql<{ n: number; opened: number }[]>`
      SELECT ${total(coupleId)} - jar_used AS n, jars_opened AS opened FROM couples WHERE id = ${coupleId}`;
    return { hearts: Math.max(0, Math.min(JAR_SIZE, row!.n)), opened: row!.opened };
  }

  app.get('/jar', async (c) => {
    const { coupleId } = await requirePaired(deps, c.get('user'));
    return c.json(await load(coupleId));
  });

  app.post('/jar/open', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    // Only counts once, also when you both tap it at the same moment. What didn't fit starts the next one.
    const opened = await sql`
      UPDATE couples SET jar_used = jar_used + ${JAR_SIZE}, jars_opened = jars_opened + 1
      WHERE id = ${coupleId} AND ${total(coupleId)} - jar_used >= ${JAR_SIZE} RETURNING id`;
    if (!opened.length) throw new ApiError(409, 'jar_not_full');

    const [moment] = await sql<{ id: string }[]>`SELECT id FROM moments WHERE couple_id = ${coupleId} ORDER BY random() LIMIT 1`;
    const [drawing] = moment
      ? []
      : await sql<{ id: string }[]>`
          SELECT id FROM drawings WHERE couple_id = ${coupleId} AND deleted_at IS NULL AND (open_at IS NULL OR open_at <= now())
          ORDER BY random() LIMIT 1`;
    const memory: JarMemory | null = moment ? { kind: 'moment', id: moment.id } : drawing ? { kind: 'drawing', id: drawing.id } : null;

    if (memory) {
      const data: MomentPushData | OpenedPushData =
        memory.kind === 'moment' ? { type: 'moment', momentId: memory.id } : { type: 'opened', drawingId: memory.id };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(
        tokens.map((to) => ({
          to,
          data,
          title: `${user.display_name ?? user.username} opened your love jar`,
          body: 'See the memory that came out',
          channelId: 'default',
          priority: 'high' as const,
          ttl: 60 * 60 * 24,
        })),
      );
    }
    return c.json({ ...(await load(coupleId)), memory });
  });

  return app;
}
