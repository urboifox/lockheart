import { upgradeWebSocket } from '@hono/node-server';
import type { KissPushData } from '@lockheart/shared';
import { Hono } from 'hono';
import type { Deps, HonoEnv } from '../context';
import { partnerPushTokens, requirePaired } from '../couples';
import { rateLimit } from '../http';
import { TouchRooms, type Line } from '../touch';

/** Thumb kiss: the live line between two phones, and asking the other one to come. */
export function kissRoutes(deps: Deps) {
  const app = new Hono<HonoEnv>();
  const rooms = new TouchRooms();

  app.get(
    '/touch',
    async (c, next) => {
      rateLimit(deps, c, `touch:${c.get('user').id}`, 120, 60 * 60_000);
      await requirePaired(deps, c.get('user'));
      await next();
    },
    upgradeWebSocket((c) => {
      const { id, couple_id: coupleId } = (c as unknown as { get: (k: 'user') => HonoEnv['Variables']['user'] }).get('user');
      let line: Line;
      return {
        onOpen: (_e, ws) => {
          line = { send: (data) => ws.send(data), close: (code, reason) => ws.close(code, reason) };
          rooms.join(coupleId!, id, line);
        },
        onMessage: (e) => {
          if (typeof e.data === 'string' && e.data.length < 200) rooms.receive(coupleId!, id, line, e.data);
        },
        onClose: () => rooms.leave(coupleId!, id, line),
      };
    }),
  );

  app.post('/kiss/call', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `kiss-call:${user.id}`, 12, 60 * 60_000);
    const { coupleId, partner } = await requirePaired(deps, user);
    if (!rooms.isHere(coupleId, partner.id)) {
      const data: KissPushData = { type: 'kiss' };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(
        tokens.map((to) => ({
          to,
          data,
          title: `${user.display_name ?? user.username} wants a thumb kiss`,
          body: 'Tap to put your finger on theirs',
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
