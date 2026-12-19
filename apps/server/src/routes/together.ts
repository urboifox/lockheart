import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import {
  CHAT_CHANNEL_ID,
  messageCreateSchema,
  messagesQuerySchema,
  momentFieldsSchema,
  momentUpdateSchema,
  statusSchema,
  todoCreateSchema,
  todoUpdateSchema,
  type ChatPushData,
  type Live,
  type Message,
  type MessagesPage,
  type Moment,
  type MomentPushData,
  type Todo,
} from '@lockheart/shared';
import { freeSpot, randomTilt } from '../board';
import type { Deps, HonoEnv, UserRow } from '../context';
import { deleteFiles, notifyCoupleUpdated, partnerPushTokens, requirePaired, toStatus } from '../couples';
import { ApiError, body, rateLimit } from '../http';
import { isUuid, photoBodyLimit, readPhotoForm, storePhoto, streamObject } from '../photos';

type TodoRow = { id: string; title: string; created_at: Date; done_at: Date | null };
type PhotoCols = { storage_key: string | null; thumb_key: string | null; width: number | null; height: number | null };
type MomentRow = PhotoCols & { id: string; title: string; date: string; x: number; y: number; tilt: number; placed_at: Date; created_at: Date };
type MessageRow = PhotoCols & { id: string; couple_id: string; sender_user_id: string | null; body: string | null; created_at: Date };

const photoOf = (r: PhotoCols) => (r.storage_key ? { width: r.width!, height: r.height! } : null);

const toTodo = (r: TodoRow): Todo => ({
  id: r.id,
  title: r.title,
  createdAt: r.created_at.toISOString(),
  doneAt: r.done_at?.toISOString() ?? null,
});

const toMoment = (r: MomentRow): Moment => ({
  id: r.id,
  title: r.title,
  date: r.date,
  photo: photoOf(r),
  x: r.x,
  y: r.y,
  tilt: r.tilt,
  placedAt: r.placed_at.toISOString(),
  createdAt: r.created_at.toISOString(),
});

const toMessage = (r: MessageRow, meId: string): Message => ({
  id: r.id,
  fromMe: r.sender_user_id === meId,
  text: r.body,
  photo: photoOf(r),
  createdAt: r.created_at.toISOString(),
});

const nameOf = (u: UserRow) => u.display_name ?? u.username;

/** Status, the things-to-do list, the board of special dates, and the chat. */
export function togetherRoutes(deps: Deps) {
  const { sql } = deps;
  // Mounted behind requireAuth in app.ts.
  const app = new Hono<HonoEnv>();

  /** The caller's couple and the :id in the path; 404 for anything malformed or not paired. */
  function target(c: Context<HonoEnv>) {
    const coupleId = c.get('user').couple_id;
    const id = c.req.param('id') ?? '';
    if (!coupleId || !isUuid(id)) throw new ApiError(404, 'not_found');
    return { coupleId, id };
  }

  // ---------- Status ----------

  app.put('/me/status', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `status:${user.id}`, 60, 60 * 60_000);
    const { status } = await body(c, statusSchema);
    const at = status ? new Date() : null;
    await sql`UPDATE users SET status = ${status}, status_at = ${at} WHERE id = ${user.id}`;
    if (user.couple_id) await notifyCoupleUpdated(deps, user.couple_id, user.id);
    return c.json({ status: toStatus({ status, status_at: at }) });
  });

  /** Everything the open app checks every few seconds, in one request. */
  app.get('/live', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const [[tap], [count]] = await Promise.all([
      sql<{ id: string; created_at: Date }[]>`
        SELECT id, created_at FROM taps WHERE couple_id = ${coupleId} AND sender_user_id = ${partner.id}
        ORDER BY created_at DESC LIMIT 1`,
      sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM messages m JOIN users me ON me.id = ${user.id}
        WHERE m.couple_id = ${coupleId} AND m.sender_user_id = ${partner.id}
          AND (me.chat_read_at IS NULL OR m.created_at > me.chat_read_at)`,
    ]);
    const live: Live = {
      tap: tap ? { id: tap.id, createdAt: tap.created_at.toISOString(), senderName: partner.display_name } : null,
      unread: count!.n,
      partnerStatus: toStatus(partner),
    };
    return c.json(live);
  });

  // ---------- Things to do together ----------

  app.get('/todos', async (c) => {
    const { coupleId } = await requirePaired(deps, c.get('user'));
    const rows = await sql<TodoRow[]>`
      SELECT * FROM todos WHERE couple_id = ${coupleId}
      ORDER BY done_at IS NOT NULL, done_at DESC, created_at DESC LIMIT 500`;
    return c.json({ items: rows.map(toTodo) });
  });

  app.post('/todos', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `todos:${user.id}`, 120, 60 * 60_000);
    const { title } = await body(c, todoCreateSchema);
    const { coupleId } = await requirePaired(deps, user);
    const [row] = await sql<TodoRow[]>`
      INSERT INTO todos (couple_id, created_by, title) VALUES (${coupleId}, ${user.id}, ${title}) RETURNING *`;
    return c.json(toTodo(row!), 201);
  });

  app.put('/todos/:id', async (c) => {
    const { coupleId, id } = target(c);
    const { title, done } = await body(c, todoUpdateSchema);
    const [row] = await sql<TodoRow[]>`
      UPDATE todos SET
        title = COALESCE(${title ?? null}, title),
        done_at = CASE ${done ?? null}::boolean WHEN true THEN COALESCE(done_at, now()) WHEN false THEN NULL ELSE done_at END
      WHERE id = ${id} AND couple_id = ${coupleId} RETURNING *`;
    if (!row) throw new ApiError(404, 'not_found');
    return c.json(toTodo(row));
  });

  app.delete('/todos/:id', async (c) => {
    const { coupleId, id } = target(c);
    const rows = await sql`DELETE FROM todos WHERE id = ${id} AND couple_id = ${coupleId} RETURNING id`;
    if (!rows.length) throw new ApiError(404, 'not_found');
    return c.json({ ok: true });
  });

  // ---------- Board ----------

  async function findMoment(c: Context<HonoEnv>): Promise<MomentRow> {
    const { coupleId, id } = target(c);
    const [row] = await sql<MomentRow[]>`SELECT * FROM moments WHERE id = ${id} AND couple_id = ${coupleId}`;
    if (!row) throw new ApiError(404, 'not_found');
    return row;
  }

  app.get('/moments', async (c) => {
    const { coupleId } = await requirePaired(deps, c.get('user'));
    const rows = await sql<MomentRow[]>`
      SELECT * FROM moments WHERE couple_id = ${coupleId} ORDER BY date DESC, created_at DESC`;
    return c.json({ items: rows.map(toMoment) });
  });

  /** Multipart: title, date and an optional `image`. */
  app.post('/moments', photoBodyLimit, async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `moments:${user.id}`, 60, 60 * 60_000);
    const { coupleId, partner } = await requirePaired(deps, user);
    const { fields, image } = await readPhotoForm(c);
    const parsed = momentFieldsSchema.safeParse(fields);
    if (!parsed.success) throw new ApiError(400, 'validation_failed', parsed.error.issues);
    const { title, date } = parsed.data;

    const id = randomUUID();
    const photo = image ? await storePhoto(deps, `couples/${coupleId}/moments/${id}`, image) : null;
    const row = await sql.begin(async (tx) => {
      // One at a time per couple, so two cards added together never land on the same spot.
      await tx`SELECT id FROM couples WHERE id = ${coupleId} FOR UPDATE`;
      const { x, y } = freeSpot(await tx<{ x: number; y: number }[]>`SELECT x, y FROM moments WHERE couple_id = ${coupleId}`);
      const [created] = await tx<MomentRow[]>`
        INSERT INTO moments (id, couple_id, created_by, title, date, storage_key, thumb_key, width, height, x, y, tilt)
        VALUES (${id}, ${coupleId}, ${user.id}, ${title}, ${date}, ${photo?.storage_key ?? null}, ${photo?.thumb_key ?? null},
                ${photo?.width ?? null}, ${photo?.height ?? null}, ${x}, ${y}, ${randomTilt()})
        RETURNING *`;
      return created!;
    });

    const data: MomentPushData = { type: 'moment', momentId: id };
    const tokens = await partnerPushTokens(deps, partner.id);
    await deps.pusher.send(
      tokens.map((to) => ({
        to,
        data,
        title: `${nameOf(user)} added to your board`,
        body: title,
        channelId: 'default',
        priority: 'high' as const,
        ttl: 60 * 60 * 24,
      })),
    );
    return c.json(toMoment(row), 201);
  });

  app.put('/moments/:id', async (c) => {
    const { coupleId, id } = target(c);
    const { title, date, position } = await body(c, momentUpdateSchema);
    const [row] = await sql<MomentRow[]>`
      UPDATE moments SET
        title = COALESCE(${title ?? null}, title),
        date = COALESCE(${date ?? null}::date, date),
        x = COALESCE(${position?.x ?? null}::double precision, x),
        y = COALESCE(${position?.y ?? null}::double precision, y),
        placed_at = CASE WHEN ${!!position} THEN now() ELSE placed_at END
      WHERE id = ${id} AND couple_id = ${coupleId} RETURNING *`;
    if (!row) throw new ApiError(404, 'not_found');
    return c.json(toMoment(row));
  });

  app.delete('/moments/:id', async (c) => {
    const row = await findMoment(c);
    await sql`DELETE FROM moments WHERE id = ${row.id}`;
    await deleteFiles(deps, [row]);
    return c.json({ ok: true });
  });

  app.get('/moments/:id/image', async (c) => streamObject(deps, c, (await findMoment(c)).storage_key));
  app.get('/moments/:id/thumb', async (c) => streamObject(deps, c, (await findMoment(c)).thumb_key));

  // ---------- Chat ----------

  async function findMessage(c: Context<HonoEnv>): Promise<MessageRow> {
    const { coupleId, id } = target(c);
    const [row] = await sql<MessageRow[]>`SELECT * FROM messages WHERE id = ${id} AND couple_id = ${coupleId}`;
    if (!row) throw new ApiError(404, 'not_found');
    return row;
  }

  /** A message with this id that already arrived (the phone is retrying), or null. */
  async function alreadySent(id: string, user: UserRow): Promise<MessageRow | null> {
    const [row] = await sql<MessageRow[]>`SELECT * FROM messages WHERE id = ${id}`;
    if (!row) return null;
    if (row.sender_user_id !== user.id || row.couple_id !== user.couple_id) throw new ApiError(409, 'id_taken');
    return row;
  }

  async function pushMessage(user: UserRow, partnerId: string, id: string, text: string) {
    const data: ChatPushData = { type: 'chat', messageId: id };
    const tokens = await partnerPushTokens(deps, partnerId);
    await deps.pusher.send(
      tokens.map((to) => ({
        to,
        data,
        title: nameOf(user),
        body: text.length > 180 ? `${text.slice(0, 179)}…` : text,
        channelId: CHAT_CHANNEL_ID,
        priority: 'high' as const,
        ttl: 60 * 60 * 24,
      })),
    );
  }

  app.get('/messages', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const q = messagesQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    const { limit, before } = q.data;
    const rows = await sql<MessageRow[]>`
      SELECT * FROM messages WHERE couple_id = ${coupleId}
      ${
        before
          ? sql`AND (created_at, id) < (SELECT created_at, id FROM messages WHERE id = ${before} AND couple_id = ${coupleId})`
          : sql``
      }
      ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`;
    const items = rows.slice(0, limit).map((r) => toMessage(r, user.id));
    const page: MessagesPage = {
      items,
      nextCursor: rows.length > limit ? items[items.length - 1]!.id : null,
      partnerReadAt: partner.chat_read_at?.toISOString() ?? null,
    };
    return c.json(page);
  });

  app.post('/messages', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `messages:${user.id}`, 90, 60_000);
    const { id, text } = await body(c, messageCreateSchema);
    const { coupleId, partner } = await requirePaired(deps, user);
    const [row] = await sql<MessageRow[]>`
      INSERT INTO messages (id, couple_id, sender_user_id, body) VALUES (${id}, ${coupleId}, ${user.id}, ${text})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (!row) return c.json(toMessage((await alreadySent(id, user))!, user.id));
    await pushMessage(user, partner.id, id, text);
    return c.json(toMessage(row, user.id), 201);
  });

  /** Multipart: id and `image`. */
  app.post('/messages/photo', photoBodyLimit, async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `photos:${user.id}`, 120, 60 * 60_000);
    const { coupleId, partner } = await requirePaired(deps, user);
    const { fields, image } = await readPhotoForm(c);
    const id = typeof fields.id === 'string' ? fields.id.toLowerCase() : '';
    if (!isUuid(id)) throw new ApiError(400, 'validation_failed');
    if (!image) throw new ApiError(400, 'missing_image');
    const existing = await alreadySent(id, user);
    if (existing) return c.json(toMessage(existing, user.id));

    // Its own random name, so two uploads racing with the same id can't touch each other's files.
    const photo = await storePhoto(deps, `couples/${coupleId}/chat/${randomUUID()}`, image);
    const [row] = await sql<MessageRow[]>`
      INSERT INTO messages (id, couple_id, sender_user_id, storage_key, thumb_key, width, height)
      VALUES (${id}, ${coupleId}, ${user.id}, ${photo.storage_key}, ${photo.thumb_key}, ${photo.width}, ${photo.height})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (!row) {
      await deleteFiles(deps, [photo]);
      return c.json(toMessage((await alreadySent(id, user))!, user.id));
    }
    await pushMessage(user, partner.id, id, 'Sent a photo');
    return c.json(toMessage(row, user.id), 201);
  });

  app.put('/messages/read', async (c) => {
    await sql`UPDATE users SET chat_read_at = now() WHERE id = ${c.get('user').id}`;
    return c.json({ ok: true });
  });

  app.delete('/messages/:id', async (c) => {
    const row = await findMessage(c);
    if (row.sender_user_id !== c.get('user').id) throw new ApiError(403, 'not_yours');
    await sql`DELETE FROM messages WHERE id = ${row.id}`;
    await deleteFiles(deps, [row]);
    return c.json({ ok: true });
  });

  app.get('/messages/:id/image', async (c) => streamObject(deps, c, (await findMessage(c)).storage_key));
  app.get('/messages/:id/thumb', async (c) => streamObject(deps, c, (await findMessage(c)).thumb_key));

  return app;
}
