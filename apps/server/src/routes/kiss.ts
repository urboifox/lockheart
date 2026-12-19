import { upgradeWebSocket } from '@hono/node-server';
import type { KissPushData } from '@lockheart/shared';
import { Hono } from 'hono';
import type { ChatRooms } from '../chat-rooms';
import type { Deps, HonoEnv } from '../context';
import { partnerPushTokens, requirePaired } from '../couples';
import { rateLimit } from '../http';
import type { JarRooms } from '../jar-rooms';
import { TouchRooms, type Line } from '../touch';

/** Touch: the live line between two phones, and asking the other one to come. With `?room=jar` the line is for opening the love jar, with `?room=chat` for the open chat. */
export function kissRoutes(deps: Deps, jar: JarRooms, chat: ChatRooms) {
  const app = new Hono<HonoEnv>();
  const touch = new TouchRooms();

  app.get(
    '/touch',
    async (c, next) => {
      // The chat is opened a lot more often.
      const isChat = c.req.query('room') === 'chat';
      rateLimit(deps, c, `${isChat ? 'chat-line' : 'touch'}:${c.get('user').id}`, isChat ? 900 : 120, 60 * 60_000);
      await requirePaired(deps, c.get('user'));
      await next();
    },
    upgradeWebSocket((c) => {
      const { id, couple_id: coupleId } = (c as unknown as { get: (k: 'user') => HonoEnv['Variables']['user'] }).get('user');
      // The same address, because nginx only lets this one through.
      const room = c.req.query('room');
      const rooms = room === 'jar' ? jar : room === 'chat' ? chat : touch;
      let line: Line;
      return {
        onOpen: (_e, ws) => {
          line = { send: (data) => ws.send(data), close: (code, reason) => ws.close(code, reason) };
          rooms.join(coupleId!, id, line);
        },
        onMessage: (e) => {
          if (typeof e.data === 'string' && e.data.length < 4000) rooms.receive(coupleId!, id, line, e.data);
        },
        onClose: () => rooms.leave(coupleId!, id, line),
      };
    }),
  );

  app.post('/kiss/call', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `kiss-call:${user.id}`, 12, 60 * 60_000);
    const { coupleId, partner } = await requirePaired(deps, user);
    if (!touch.isHere(coupleId, partner.id)) {
      const data: KissPushData = { type: 'kiss' };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(
        tokens.map((to) => ({
          to,
          data,
          title: `${user.display_name ?? user.username} is reaching for you`,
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
