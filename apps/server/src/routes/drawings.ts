import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import sharp from 'sharp';
import {
  MAX_DRAWING_BYTES,
  drawingUploadFieldsSchema,
  drawingsQuerySchema,
  LEGACY_TAP_CHANNEL_ID,
  loveSchema,
  tapSchema,
  type Drawing,
  type DrawingPushData,
  type DrawingsPage,
  type LatestTap,
  type LovePushData,
  type TapPushData,
} from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { ApiError, body, rateLimit } from '../http';
import { coupleMembers } from './me';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Used by the history grid and the home screen drawing widget.
const THUMB_WIDTH = 480;

type DrawingRow = {
  id: string;
  couple_id: string;
  sender_user_id: string | null;
  sender_name: string | null;
  storage_key: string;
  thumb_key: string;
  width: number;
  height: number;
  has_photo: boolean;
  created_at: Date;
  sent_at: Date;
  loved: boolean;
};

const toDrawing = (r: DrawingRow, meId: string): Drawing => ({
  id: r.id,
  senderUserId: r.sender_user_id ?? '',
  senderName: r.sender_name,
  fromMe: r.sender_user_id === meId,
  width: r.width,
  height: r.height,
  hasPhoto: r.has_photo,
  createdAt: r.created_at.toISOString(),
  sentAt: (r.sent_at ?? r.created_at).toISOString(),
  loved: r.loved,
});

/** Returns the caller's couple and partner, or throws 403 if not paired. */
async function requirePaired(deps: Deps, user: UserRow) {
  if (!user.couple_id) throw new ApiError(403, 'not_paired');
  const members = await coupleMembers(deps, user.couple_id);
  const partner = members.find((m) => m.id !== user.id);
  if (!partner) throw new ApiError(403, 'not_paired');
  return { coupleId: user.couple_id, partner };
}

async function partnerPushTokens(deps: Deps, partnerId: string): Promise<string[]> {
  const rows = await deps.sql<{ expo_push_token: string }[]>`
    SELECT expo_push_token FROM sessions WHERE user_id = ${partnerId} AND expo_push_token IS NOT NULL`;
  return rows.map((r) => r.expo_push_token);
}

/** Partner's phones with the heartbeat channel each one has (older builds: the original channel). */
async function partnerTapTargets(deps: Deps, partnerId: string): Promise<{ to: string; channelId: string }[]> {
  const rows = await deps.sql<{ expo_push_token: string; tap_channel: string | null }[]>`
    SELECT expo_push_token, tap_channel FROM sessions WHERE user_id = ${partnerId} AND expo_push_token IS NOT NULL`;
  return rows.map((r) => ({ to: r.expo_push_token, channelId: r.tap_channel ?? LEGACY_TAP_CHANNEL_ID }));
}

export function drawingRoutes(deps: Deps) {
  const { sql, storage } = deps;
  // Mounted behind requireAuth in app.ts.
  const app = new Hono<HonoEnv>();

  /** A drawing only if it belongs to the caller's couple (otherwise 404, never revealing it exists). */
  async function findOwnDrawing(c: Context<HonoEnv>): Promise<DrawingRow> {
    const user = c.get('user');
    const id = c.req.param('id') ?? '';
    if (!user.couple_id || !/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, 'not_found');
    const [row] = await sql<DrawingRow[]>`
      SELECT d.*, u.display_name AS sender_name
      FROM drawings d LEFT JOIN users u ON u.id = d.sender_user_id
      WHERE d.id = ${id} AND d.couple_id = ${user.couple_id} AND d.deleted_at IS NULL`;
    if (!row) throw new ApiError(404, 'not_found');
    return row;
  }

  async function streamObject(c: Context<HonoEnv>, key: string) {
    const obj = await storage.get(key);
    if (!obj) throw new ApiError(404, 'not_found');
    c.header('Content-Type', obj.contentType);
    if (obj.size != null) c.header('Content-Length', String(obj.size));
    // Content for a drawing id never changes; let the phone cache it privately.
    c.header('Cache-Control', 'private, max-age=31536000, immutable');
    return c.body(Readable.toWeb(obj.stream) as ReadableStream);
  }

  app.post(
    '/drawings',
    bodyLimit({
      maxSize: MAX_DRAWING_BYTES + 64 * 1024, // multipart overhead
      onError: () => {
        throw new ApiError(413, 'too_large');
      },
    }),
    async (c) => {
      const user = c.get('user');
      rateLimit(deps, c, `drawings:${user.id}`, 60, 60 * 60_000);
      const { coupleId, partner } = await requirePaired(deps, user);

      let form: Record<string, string | File | (string | File)[]>;
      try {
        form = await c.req.parseBody();
      } catch {
        throw new ApiError(400, 'invalid_multipart');
      }
      const file = form['image'];
      if (!(file instanceof File)) throw new ApiError(400, 'missing_image');
      if (file.size > MAX_DRAWING_BYTES) throw new ApiError(413, 'too_large');
      const fields = drawingUploadFieldsSchema.safeParse({
        width: form['width'],
        height: form['height'],
        hasPhoto: form['hasPhoto'] ?? 'false',
      });
      if (!fields.success) throw new ApiError(400, 'validation_failed', fields.error.issues);

      const png = Buffer.from(await file.arrayBuffer());
      if (png.length < 8 || !png.subarray(0, 8).equals(PNG_MAGIC)) throw new ApiError(415, 'png_required');

      let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
      let thumb: Buffer;
      try {
        meta = await sharp(png, { limitInputPixels: 4096 * 8192 }).metadata();
        thumb = await sharp(png).resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
      } catch {
        throw new ApiError(415, 'invalid_image');
      }

      const id = randomUUID();
      const storageKey = await storage.put(`couples/${coupleId}/${id}.png`, png, 'image/png');
      const thumbKey = await storage.put(`couples/${coupleId}/${id}_thumb.webp`, thumb, 'image/webp');

      const [row] = await sql<DrawingRow[]>`
        INSERT INTO drawings (id, couple_id, sender_user_id, last_sent_by, storage_key, thumb_key, width, height, has_photo)
        VALUES (${id}, ${coupleId}, ${user.id}, ${user.id}, ${storageKey}, ${thumbKey},
                ${meta.width ?? fields.data.width}, ${meta.height ?? fields.data.height}, ${fields.data.hasPhoto})
        RETURNING *, ${user.display_name}::text AS sender_name`;

      // Data-only, high-priority push: wakes the partner's app (even when closed) to set the lock screen.
      const data: DrawingPushData = { type: 'drawing', drawingId: id };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(tokens.map((to) => ({ to, data, priority: 'high' as const, ttl: 60 * 60 * 24 })));

      return c.json(toDrawing(row!, user.id), 201);
    },
  );

  app.get('/drawings', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(403, 'not_paired');
    const q = drawingsQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    const { limit, before } = q.data;
    const rows = await sql<DrawingRow[]>`
      SELECT d.*, u.display_name AS sender_name
      FROM drawings d LEFT JOIN users u ON u.id = d.sender_user_id
      WHERE d.couple_id = ${user.couple_id} AND d.deleted_at IS NULL
      ${
        before
          ? sql`AND (d.created_at, d.id) < (SELECT created_at, id FROM drawings WHERE id = ${before} AND couple_id = ${user.couple_id})`
          : sql``
      }
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT ${limit + 1}`;
    const items = rows.slice(0, limit).map((r) => toDrawing(r, user.id));
    const page: DrawingsPage = { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
    return c.json(page);
  });

  /** The newest drawing my partner sent me, including ones sent again (the one that should be on my lock screen). */
  app.get('/drawings/latest', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(403, 'not_paired');
    const [row] = await sql<DrawingRow[]>`
      SELECT d.*, u.display_name AS sender_name
      FROM drawings d LEFT JOIN users u ON u.id = d.sender_user_id
      WHERE d.couple_id = ${user.couple_id} AND d.deleted_at IS NULL
        AND d.last_sent_by IS DISTINCT FROM ${user.id}
      ORDER BY d.sent_at DESC, d.id DESC LIMIT 1`;
    return c.json({ drawing: row ? toDrawing(row, user.id) : null });
  });

  app.get('/drawings/:id', async (c) => c.json(toDrawing(await findOwnDrawing(c), c.get('user').id)));
  app.get('/drawings/:id/image', async (c) => streamObject(c, (await findOwnDrawing(c)).storage_key));
  app.get('/drawings/:id/thumb', async (c) => streamObject(c, (await findOwnDrawing(c)).thumb_key));

  /** Sends an existing drawing to the partner's lock screen again. No new drawing or history entry is created. */
  app.post('/drawings/:id/resend', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `resend:${user.id}`, 60, 60 * 60_000);
    const { partner } = await requirePaired(deps, user);
    const row = await findOwnDrawing(c);
    await sql`UPDATE drawings SET sent_at = now(), last_sent_by = ${user.id} WHERE id = ${row.id}`;
    const data: DrawingPushData = { type: 'drawing', drawingId: row.id };
    const tokens = await partnerPushTokens(deps, partner.id);
    await deps.pusher.send(tokens.map((to) => ({ to, data, priority: 'high' as const, ttl: 60 * 60 * 24 })));
    return c.json({ ok: true });
  });

  /** Puts a heart on (or takes it off) a drawing the partner made. They hear about it the first time only. */
  app.put('/drawings/:id/love', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `love:${user.id}`, 120, 60 * 60_000);
    const { loved } = await body(c, loveSchema);
    const { partner } = await requirePaired(deps, user);
    const row = await findOwnDrawing(c);
    if (row.sender_user_id === user.id) throw new ApiError(403, 'own_drawing');
    // Only one request can claim the first time, so a double tap never notifies twice.
    const [first] = loved
      ? await sql`UPDATE drawings SET loved = true, loved_at = now() WHERE id = ${row.id} AND loved_at IS NULL RETURNING id`
      : [];
    if (!first) await sql`UPDATE drawings SET loved = ${loved} WHERE id = ${row.id}`;
    if (first && row.sender_user_id === partner.id) {
      const data: LovePushData = { type: 'love', drawingId: row.id };
      const targets = await partnerTapTargets(deps, partner.id);
      await deps.pusher.send(
        targets.map(({ to, channelId }) => ({
          to,
          data,
          title: `${user.display_name ?? user.username} loved your drawing ♡`,
          channelId,
          priority: 'high' as const,
          ttl: 60 * 60 * 24,
        })),
      );
    }
    return c.json(toDrawing({ ...row, loved }, user.id));
  });

  app.delete('/drawings/:id', async (c) => {
    const row = await findOwnDrawing(c);
    await sql`UPDATE drawings SET deleted_at = now() WHERE id = ${row.id}`;
    await storage.delete(row.storage_key).catch((e) => console.error('[storage] delete failed', e));
    await storage.delete(row.thumb_key).catch((e) => console.error('[storage] delete failed', e));
    return c.json({ ok: true });
  });

  // ---------- Thinking of you ----------

  app.post('/taps', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `taps:${user.id}`, 30, 60_000);
    const { pattern } = await body(c, tapSchema);
    const { coupleId, partner } = await requirePaired(deps, user);
    const [tap] = await sql<{ id: string }[]>`
      INSERT INTO taps (couple_id, sender_user_id, pattern) VALUES (${coupleId}, ${user.id}, ${pattern}) RETURNING id`;

    const data: TapPushData = { type: 'tap', pattern, tapId: tap!.id };
    const targets = await partnerTapTargets(deps, partner.id);
    await deps.pusher.send(
      targets.map(({ to, channelId }) => ({
        to,
        data,
        title: `${user.display_name ?? user.username} is thinking of you ♡`,
        channelId,
        priority: 'high' as const,
        ttl: 60 * 30,
      })),
    );
    return c.json({ ok: true, id: tap!.id }, 201);
  });

  /** Newest tap from the partner. The app polls this while it's open, so taps arrive even without push. */
  app.get('/taps/latest', async (c) => {
    const user = c.get('user');
    const { coupleId } = await requirePaired(deps, user);
    const [row] = await sql<{ id: string; created_at: Date; display_name: string | null }[]>`
      SELECT t.id, t.created_at, u.display_name FROM taps t JOIN users u ON u.id = t.sender_user_id
      WHERE t.couple_id = ${coupleId} AND t.sender_user_id <> ${user.id}
      ORDER BY t.created_at DESC LIMIT 1`;
    const res: LatestTap = {
      tap: row ? { id: row.id, createdAt: row.created_at.toISOString(), senderName: row.display_name } : null,
    };
    return c.json(res);
  });

  return app;
}
