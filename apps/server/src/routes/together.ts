import { createHash, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import {
  isSealed,
  sealedVoiceSchema,
  CHAT_CHANNEL_ID,
  messageCreateSchema,
  messageEditSchema,
  messagesQuerySchema,
  momentFieldsSchema,
  momentUpdateSchema,
  reactionSchema,
  savedMessagesQuerySchema,
  savedSchema,
  STATUSES,
  statusSchema,
  todoCreateSchema,
  todoUpdateSchema,
  voiceSchema,
  type ArrivedPushData,
  type ChatPushData,
  type Live,
  type Message,
  type MessagesPage,
  type Moment,
  type MomentPushData,
  type Reaction,
  type SavedMessagesPage,
  type StatusId,
  type Todo,
} from '@lockheart/shared';
import { freeSpot, randomTilt } from '../board';
import type { ChatRooms } from '../chat-rooms';
import type { Deps, HonoEnv, UserRow } from '../context';
import {
  deleteFiles,
  dropOriginals,
  mustBeSealed,
  nowTrue,
  notifyCoupleUpdated,
  partnerPushTokens,
  requirePaired,
  toStatus,
} from '../couples';
import { ApiError, body, rateLimit } from '../http';
import type { Receipts } from '../receipts';
import { loadJar } from './jar';
import { isSealedFile, isUuid, photoBodyLimit, readPhotoForm, storeAnyPhoto, streamObject, voiceBodyLimit } from '../photos';

type TodoRow = { id: string; title: string; created_at: Date; done_at: Date | null };
type PhotoCols = { storage_key: string | null; thumb_key: string | null; width: number | null; height: number | null };
type MomentRow = PhotoCols & {
  couple_id: string;
  id: string;
  title: string;
  date: string;
  x: number;
  y: number;
  tilt: number;
  color: string | null;
  placed_at: Date;
  created_at: Date;
};
type MessageRow = PhotoCols & {
  id: string;
  couple_id: string;
  sender_user_id: string | null;
  body: string | null;
  created_at: Date;
  voice_ms: number | null;
  voice_wave: number[] | null;
  played_at: Date | null;
};
/** A message with what's shown around it: what it answers, and both reactions. */
type FullMessageRow = MessageRow & {
  edited_at: Date | null;
  reply_id: string | null;
  reply_sender: string | null;
  reply_body: string | null;
  reply_voice: boolean;
  my_reaction: Reaction | null;
  their_reaction: Reaction | null;
  saved: boolean;
};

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
  photo: r.storage_key
    ? { width: r.width!, height: r.height!, version: createHash('sha1').update(r.storage_key).digest('hex').slice(0, 8) }
    : null,
  x: r.x,
  y: r.y,
  tilt: r.tilt,
  color: r.color,
  placedAt: r.placed_at.toISOString(),
  createdAt: r.created_at.toISOString(),
});

const toMessage = (r: FullMessageRow, meId: string): Message => ({
  id: r.id,
  fromMe: r.sender_user_id === meId,
  text: r.voice_ms == null ? r.body : null,
  photo: r.voice_ms == null ? photoOf(r) : null,
  voice:
    r.voice_ms == null ? null : { ms: r.voice_ms, wave: r.voice_wave ?? [], ...(r.body ? { sealed: r.body } : {}), played: !!r.played_at },
  createdAt: r.created_at.toISOString(),
  edited: !!r.edited_at,
  replyTo: r.reply_id
    ? {
        id: r.reply_id,
        fromMe: r.reply_sender === meId,
        text: r.reply_voice ? null : r.reply_body,
        ...(r.reply_voice ? { voice: true } : {}),
      }
    : null,
  reactions: { mine: r.my_reaction, theirs: r.their_reaction },
  saved: r.saved,
});

/** The chat says it's open every 3 seconds; after this long without it, they left. */
const HERE_MS = 10_000;

const nameOf = (u: UserRow) => u.display_name ?? u.username;
const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Status, the things-to-do list, the board of special dates, and the chat. */
export function togetherRoutes(deps: Deps, chat: ChatRooms, receipts: Receipts) {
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

  /** The visible one. The silent refresh goes separately: the app isn't woken by a push that has a title. */
  async function pushStatus(user: UserRow, status: StatusId) {
    const { partner } = await requirePaired(deps, user);
    const tokens = await partnerPushTokens(deps, partner.id);
    await deps.pusher.send(
      tokens.map((to) => ({
        to,
        data: { type: 'couple_updated' },
        title: `${nameOf(user)} ${STATUSES.find((s) => s.id === status)!.notice}`,
        channelId: 'default',
        priority: 'high' as const,
        // Old news after a few hours.
        ttl: 60 * 60 * 4,
      })),
    );
  }

  app.put('/me/status', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `status:${user.id}`, 60, 60 * 60_000);
    const { status } = await body(c, statusSchema);
    const at = status ? new Date() : null;
    const [before] = await sql<
      { status: string | null; status_at: Date | null }[]
    >`SELECT status, status_at FROM users WHERE id = ${user.id}`;
    const changed = status !== (toStatus(before!)?.id ?? null);
    await sql`UPDATE users SET status = ${status}, status_at = ${at} WHERE id = ${user.id}`;
    if (user.couple_id) {
      await notifyCoupleUpdated(deps, user.couple_id, user.id);
      if (status && changed) await pushStatus(user, status);
    }
    return c.json({ status: toStatus({ status, status_at: at }) });
  });

  /** Everything the open app checks every few seconds, in one request. */
  app.get('/live', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const [[tap], [count], , jar, [key]] = await Promise.all([
      sql<{ id: string; created_at: Date }[]>`
        SELECT id, created_at FROM taps WHERE couple_id = ${coupleId} AND sender_user_id = ${partner.id}
        ORDER BY created_at DESC LIMIT 1`,
      sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM messages m JOIN users me ON me.id = ${user.id}
        WHERE m.couple_id = ${coupleId} AND m.sender_user_id = ${partner.id}
          AND (me.chat_read_at IS NULL OR m.created_at > me.chat_read_at)`,
      markDelivered(user.id, coupleId),
      loadJar(deps, coupleId),
      sql<{ mark: string }[]>`
        SELECT concat_ws('/', key_version, sealed_at IS NOT NULL, (SELECT key_open FROM users WHERE id = ${partner.id}),
          (SELECT left(promise, 8) FROM key_handovers WHERE couple_id = ${coupleId})) AS mark FROM couples WHERE id = ${coupleId}`,
    ]);
    const live: Live = {
      tap: tap ? { id: tap.id, createdAt: tap.created_at.toISOString(), senderName: partner.display_name } : null,
      unread: count!.n,
      partnerStatus: toStatus(partner),
      jar,
      keys: key!.mark,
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
    const { title, id } = await body(c, todoCreateSchema);
    const { coupleId, sealed } = await requirePaired(deps, user);
    mustBeSealed(sealed, title);
    const [row] = await sql<TodoRow[]>`
      INSERT INTO todos (id, couple_id, created_by, title) VALUES (${id ?? randomUUID()}, ${coupleId}, ${user.id}, ${title})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (!row) throw new ApiError(409, 'id_taken');
    return c.json(toTodo(row!), 201);
  });

  app.put('/todos/:id', async (c) => {
    const { coupleId, id } = target(c);
    const { title, done } = await body(c, todoUpdateSchema);
    mustBeSealed((await requirePaired(deps, c.get('user'))).sealed, title);
    const [row] = await sql<TodoRow[]>`
      UPDATE todos SET
        title = COALESCE(${title ?? null}, title),
        done_at = CASE ${done ?? null}::boolean WHEN true THEN COALESCE(done_at, now()) WHEN false THEN NULL ELSE done_at END
      WHERE id = ${id} AND couple_id = ${coupleId} RETURNING *`;
    if (!row) throw new ApiError(404, 'not_found');
    if (title) await nowTrue(deps, coupleId, id);
    return c.json(toTodo(row));
  });

  app.delete('/todos/:id', async (c) => {
    const { coupleId, id } = target(c);
    const rows = await sql`DELETE FROM todos WHERE id = ${id} AND couple_id = ${coupleId} RETURNING id`;
    if (!rows.length) throw new ApiError(404, 'not_found');
    await dropOriginals(deps, [id]);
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
    const { coupleId, partner, sealed } = await requirePaired(deps, user);
    const { fields, image } = await readPhotoForm(c);
    const parsed = momentFieldsSchema.safeParse(fields);
    if (!parsed.success) throw new ApiError(400, 'validation_failed', parsed.error.issues);
    const { title, date, color } = parsed.data;
    mustBeSealed(sealed, title);

    const id = parsed.data.id ?? randomUUID();
    if ((await sql`SELECT 1 FROM moments WHERE id = ${id}`).length) throw new ApiError(409, 'id_taken');
    const photo = image ? await storeAnyPhoto(deps, `couples/${coupleId}/moments/${id}`, image, fields, sealed) : null;
    const row = await sql.begin(async (tx) => {
      // One at a time per couple, so two cards added together never land on the same spot.
      await tx`SELECT id FROM couples WHERE id = ${coupleId} FOR UPDATE`;
      const { x, y } = freeSpot(await tx<{ x: number; y: number }[]>`SELECT x, y FROM moments WHERE couple_id = ${coupleId}`);
      const [created] = await tx<MomentRow[]>`
        INSERT INTO moments (id, couple_id, created_by, title, date, storage_key, thumb_key, width, height, x, y, tilt, color)
        VALUES (${id}, ${coupleId}, ${user.id}, ${title}, ${date}, ${photo?.storage_key ?? null}, ${photo?.thumb_key ?? null},
                ${photo?.width ?? null}, ${photo?.height ?? null}, ${x}, ${y}, ${randomTilt()}, ${color ?? null})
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
        ...(isSealed(title) ? {} : { body: title }),
        channelId: 'default',
        priority: 'high' as const,
        ttl: 60 * 60 * 24,
      })),
    );
    return c.json(toMoment(row), 201);
  });

  app.put('/moments/:id', async (c) => {
    const { coupleId, id } = target(c);
    const { title, date, color, position } = await body(c, momentUpdateSchema);
    mustBeSealed((await requirePaired(deps, c.get('user'))).sealed, title);
    const [row] = await sql<MomentRow[]>`
      UPDATE moments SET
        title = COALESCE(${title ?? null}, title),
        date = COALESCE(${date ?? null}::date, date),
        color = COALESCE(${color ?? null}, color),
        x = COALESCE(${position?.x ?? null}::double precision, x),
        y = COALESCE(${position?.y ?? null}::double precision, y),
        placed_at = CASE WHEN ${!!position} THEN now() ELSE placed_at END
      WHERE id = ${id} AND couple_id = ${coupleId} RETURNING *`;
    if (!row) throw new ApiError(404, 'not_found');
    if (title) await nowTrue(deps, coupleId, id);
    return c.json(toMoment(row));
  });

  /** Multipart `image`: adds a photo to a card, or replaces the one it has. */
  app.put('/moments/:id/photo', photoBodyLimit, async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `moments:${user.id}`, 60, 60 * 60_000);
    const before = await findMoment(c);
    const { sealed } = await requirePaired(deps, user);
    const { fields, image } = await readPhotoForm(c);
    if (!image) throw new ApiError(400, 'missing_image');
    // A new name each time: the old photo stays in phones' caches under the old one.
    const photo = await storeAnyPhoto(
      deps,
      `couples/${user.couple_id}/moments/${before.id}-${randomUUID().slice(0, 8)}`,
      image,
      fields,
      sealed,
    );
    return c.json(toMoment(await replacePhoto(before.id, photo)));
  });

  app.delete('/moments/:id/photo', async (c) => {
    const { id } = await findMoment(c);
    return c.json(toMoment(await replacePhoto(id, { storage_key: null, thumb_key: null, width: null, height: null })));
  });

  /** Swaps a card's photo, then deletes the files nothing points to anymore. */
  async function replacePhoto(id: string, photo: PhotoCols): Promise<MomentRow> {
    const result = await sql.begin(async (tx) => {
      const [old] = await tx<MomentRow[]>`SELECT * FROM moments WHERE id = ${id} FOR UPDATE`;
      const [row] = await tx<MomentRow[]>`
        UPDATE moments SET storage_key = ${photo.storage_key}, thumb_key = ${photo.thumb_key}, width = ${photo.width}, height = ${photo.height}
        WHERE id = ${id} RETURNING *`;
      return { old, row };
    });
    await deleteFiles(deps, [result.old ?? photo]);
    if (result.row) await nowTrue(deps, result.row.couple_id, id);
    if (!result.row) throw new ApiError(404, 'not_found'); // deleted meanwhile
    return result.row;
  }

  app.delete('/moments/:id', async (c) => {
    const row = await findMoment(c);
    await sql`DELETE FROM moments WHERE id = ${row.id}`;
    await deleteFiles(deps, [row, ...(await dropOriginals(deps, [row.id]))]);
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

  /** Who has the chat on screen, by when they last said so. Kept in memory: it's only true for seconds. */
  const inChat = new Map<string, number>();
  const isInChat = (id: string) => Date.now() - (inChat.get(id) ?? 0) < HERE_MS;

  /** This user's phone has everything their partner sent so far. */
  const markDelivered = (userId: string, coupleId: string) => receipts.arrived(userId, coupleId);

  const fullMessages = (meId: string) => sql`
    SELECT m.*, r.id AS reply_id, r.sender_user_id AS reply_sender, CASE WHEN r.body LIKE 'e1:%' THEN r.body ELSE left(r.body, 160) END AS reply_body, r.voice_ms IS NOT NULL AS reply_voice,
      (SELECT reaction FROM message_reactions WHERE message_id = m.id AND user_id = ${meId}) AS my_reaction,
      (SELECT reaction FROM message_reactions WHERE message_id = m.id AND user_id <> ${meId} LIMIT 1) AS their_reaction,
      EXISTS (SELECT 1 FROM saved_messages WHERE message_id = m.id AND user_id = ${meId}) AS saved
    FROM messages m LEFT JOIN messages r ON r.id = m.reply_to`;

  /** Right onto the partner's screen if they have the chat open. */
  async function showPartner(id: string, coupleId: string, userId: string, partnerId: string) {
    if (!chat.isOpen(coupleId, partnerId)) return;
    const [row] = await sql<FullMessageRow[]>`${fullMessages(partnerId)} WHERE m.id = ${id}`;
    if (row) chat.sent(coupleId, userId, toMessage(row, partnerId));
  }

  async function answerWith(id: string, user: UserRow): Promise<Message> {
    const [row] = await sql<FullMessageRow[]>`${fullMessages(user.id)} WHERE m.id = ${id} AND m.couple_id = ${user.couple_id}`;
    if (!row) throw new ApiError(404, 'not_found');
    return toMessage(row, user.id);
  }

  /** Null when the message being answered is gone (or never was theirs to answer). */
  const replyTarget = (id: string | null | undefined, coupleId: string) =>
    sql`(SELECT id FROM messages WHERE id = ${id ?? null}::uuid AND couple_id = ${coupleId})`;

  /** A message with this id that already arrived (the phone is retrying), or null. */
  async function alreadySent(id: string, user: UserRow): Promise<MessageRow | null> {
    const [row] = await sql<MessageRow[]>`SELECT * FROM messages WHERE id = ${id}`;
    if (!row) return null;
    if (row.sender_user_id !== user.id || row.couple_id !== user.couple_id) throw new ApiError(409, 'id_taken');
    return row;
  }

  async function pushMessage(user: UserRow, partnerId: string, id: string, text: string, { isNew = true, voice = false } = {}) {
    const tokens = await partnerPushTokens(deps, partnerId);
    if (!tokens.length) return;
    const data: ChatPushData = {
      type: 'chat',
      messageId: id,
      ...(isNew ? { receipt: receipts.give(partnerId, user.couple_id!, id) } : {}),
    };
    // Not high priority: Android limits silent high ones, and drawings need those.
    const ask = (more: Partial<ArrivedPushData> = {}) =>
      tokens.map((to) => ({ to, data: { type: 'arrived', ...more }, priority: 'normal' as const, ttl: 60 * 60 * 24 }));
    // A voice message is fetched early, so that one wakes the app right away.
    const askNow = isNew && voice && !isInChat(partnerId);
    // Not waited for: the sender's phone shouldn't hang on the push service.
    void deps.pusher
      .send([
        ...tokens.map((to) => ({
          to,
          data,
          title: nameOf(user),
          body: shorten(text, 180),
          channelId: CHAT_CHANNEL_ID,
          priority: 'high' as const,
          ttl: 60 * 60 * 24,
        })),
        ...(askNow ? ask({ voiceId: id }) : []),
      ])
      .catch((err) => console.error('[push] message', err));
    // The phone says it by itself. Older apps can't, and it can go wrong: then the app is woken up to say it.
    if (isNew && !askNow) setTimeout(() => void askAgain(), deps.askArrivedAfterMs ?? 8000).unref();
    async function askAgain() {
      try {
        if (!(await receipts.hasArrived(partnerId, id))) await deps.pusher.send(ask());
      } catch (err) {
        console.error('[push] arrived', err);
      }
    }
  }

  /** The fields of a voice message, locked (its dots are in the text) or not. */
  function readVoice(fields: Record<string, unknown>, sound: Buffer, sealed: boolean) {
    if (isSealedFile(sound)) {
      const locked = sealedVoiceSchema.safeParse(fields);
      if (!locked.success) throw new ApiError(400, 'validation_failed');
      return { ms: locked.data.ms, wave: null, text: locked.data.text };
    }
    let wave: unknown;
    try {
      wave = JSON.parse(String(fields.wave));
    } catch {
      // Refused right below.
    }
    const voice = voiceSchema.safeParse({ ms: fields.ms, wave });
    // An MP4 file says "ftyp" right after its first four bytes.
    if (!voice.success || sound.toString('latin1', 4, 8) !== 'ftyp') throw new ApiError(400, 'validation_failed');
    if (sealed) throw new ApiError(409, 'must_be_sealed');
    return { ...voice.data, text: null };
  }

  app.get('/messages', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const q = messagesQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    const { limit, before, here, read } = q.data;
    const askedAt = new Date();
    if (here) inChat.set(user.id, Date.now());
    const rows = await sql<FullMessageRow[]>`
      ${fullMessages(user.id)} WHERE m.couple_id = ${coupleId}
      ${
        before
          ? sql`AND (m.created_at, m.id) < (SELECT created_at, id FROM messages WHERE id = ${before} AND couple_id = ${coupleId})`
          : sql``
      }
      ORDER BY m.created_at DESC, m.id DESC LIMIT ${limit + 1}`;
    const items = rows.slice(0, limit).map((r) => toMessage(r, user.id));
    const newest = items.find((m) => !m.fromMe)?.createdAt;
    const unseen = newest && (!user.chat_read_at || user.chat_read_at.toISOString() < newest);
    if (!before && read && unseen) await chat.read(coupleId, user.id, askedAt);
    if (!before) await markDelivered(user.id, coupleId);
    const page: MessagesPage = {
      items,
      nextCursor: rows.length > limit ? items[items.length - 1]!.id : null,
      partnerReadAt: partner.chat_read_at?.toISOString() ?? null,
      partnerDeliveredAt: partner.chat_delivered_at?.toISOString() ?? null,
      partnerHere: isInChat(partner.id),
    };
    return c.json(page);
  });

  app.post('/messages', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `messages:${user.id}`, 90, 60_000);
    const { id, text, replyTo } = await body(c, messageCreateSchema);
    const { coupleId, partner, sealed } = await requirePaired(deps, user);
    mustBeSealed(sealed, text);
    const [row] = await sql<MessageRow[]>`
      INSERT INTO messages (id, couple_id, sender_user_id, body, reply_to)
      VALUES (${id}, ${coupleId}, ${user.id}, ${text}, ${replyTarget(replyTo, coupleId)})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (row) {
      await showPartner(id, coupleId, user.id, partner.id);
      await pushMessage(user, partner.id, id, isSealed(text) ? 'Sent you a message' : text);
    } else await alreadySent(id, user);
    return c.json(await answerWith(id, user), row ? 201 : 200);
  });

  /** Multipart: id, `image`, and optionally replyTo and a caption (`text`). */
  app.post('/messages/photo', photoBodyLimit, async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `photos:${user.id}`, 120, 60 * 60_000);
    const { coupleId, partner, sealed } = await requirePaired(deps, user);
    const { fields, image } = await readPhotoForm(c);
    const id = typeof fields.id === 'string' ? fields.id.toLowerCase() : '';
    if (!isUuid(id)) throw new ApiError(400, 'validation_failed');
    if (!image) throw new ApiError(400, 'missing_image');
    const replyTo = typeof fields.replyTo === 'string' && isUuid(fields.replyTo) ? fields.replyTo : null;
    const caption = (typeof fields.text === 'string' && fields.text.trim()) || null;
    if (caption && !messageEditSchema.safeParse({ text: caption }).success) throw new ApiError(400, 'validation_failed');
    mustBeSealed(sealed, caption);
    if (await alreadySent(id, user)) return c.json(await answerWith(id, user));

    // Its own random name, so two uploads racing with the same id can't touch each other's files.
    const photo = await storeAnyPhoto(deps, `couples/${coupleId}/chat/${randomUUID()}`, image, fields, sealed);
    const [row] = await sql<MessageRow[]>`
      INSERT INTO messages (id, couple_id, sender_user_id, body, storage_key, thumb_key, width, height, reply_to)
      VALUES (${id}, ${coupleId}, ${user.id}, ${caption}, ${photo.storage_key}, ${photo.thumb_key}, ${photo.width}, ${photo.height},
              ${replyTarget(replyTo, coupleId)})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (!row) {
      await deleteFiles(deps, [photo]);
      await alreadySent(id, user);
      return c.json(await answerWith(id, user));
    }
    await showPartner(id, coupleId, user.id, partner.id);
    await pushMessage(user, partner.id, id, caption && !isSealed(caption) ? `Photo: ${caption}` : 'Sent a photo');
    return c.json(await answerWith(id, user), 201);
  });

  /** Multipart: id, the recording, `ms`, `wave` and an optional replyTo. */
  app.post('/messages/voice', voiceBodyLimit, async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `voice:${user.id}`, 240, 60 * 60_000);
    const { coupleId, partner, sealed } = await requirePaired(deps, user);
    const { fields, image: sound } = await readPhotoForm(c);
    const id = typeof fields.id === 'string' ? fields.id.toLowerCase() : '';
    if (!isUuid(id) || !sound) throw new ApiError(400, 'validation_failed');
    const replyTo = typeof fields.replyTo === 'string' && isUuid(fields.replyTo) ? fields.replyTo : null;
    if (await alreadySent(id, user)) return c.json(await answerWith(id, user));

    const { ms, wave, text } = readVoice(fields, sound, sealed);
    const path = `couples/${coupleId}/voice/${randomUUID()}`;
    const key = text
      ? await deps.storage.put(`${path}.sealed`, sound, 'application/octet-stream')
      : await deps.storage.put(`${path}.m4a`, sound, 'audio/mp4');
    const [row] = await sql<MessageRow[]>`
      INSERT INTO messages (id, couple_id, sender_user_id, body, storage_key, voice_ms, voice_wave, reply_to)
      VALUES (${id}, ${coupleId}, ${user.id}, ${text}, ${key}, ${ms}, ${wave}, ${replyTarget(replyTo, coupleId)})
      ON CONFLICT (id) DO NOTHING RETURNING *`;
    if (!row) {
      await deleteFiles(deps, [{ storage_key: key, thumb_key: null }]);
      await alreadySent(id, user);
      return c.json(await answerWith(id, user));
    }
    await showPartner(id, coupleId, user.id, partner.id);
    const seconds = Math.max(1, Math.round(ms / 1000));
    await pushMessage(user, partner.id, id, `Voice message (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})`, {
      voice: true,
    });
    return c.json(await answerWith(id, user), 201);
  });

  app.get('/messages/:id/voice', async (c) => {
    const row = await findMessage(c);
    return streamObject(deps, c, row.voice_ms == null ? null : row.storage_key);
  });

  /** You listened to your partner's voice message. They get to see that. */
  app.put('/messages/:id/played', async (c) => {
    const user = c.get('user');
    const row = await findMessage(c);
    if (row.voice_ms == null) throw new ApiError(404, 'not_found');
    if (row.sender_user_id === user.id) throw new ApiError(403, 'not_yours');
    const { count } = await sql`UPDATE messages SET played_at = now() WHERE id = ${row.id} AND played_at IS NULL`;
    if (count) chat.changed(row.couple_id, user.id);
    return c.json({ ok: true });
  });

  app.put('/messages/read', async (c) => {
    const { id, couple_id: coupleId } = c.get('user');
    if (coupleId) await chat.read(coupleId, id);
    return c.json({ ok: true });
  });

  /** The phone got the push, even with the app closed. */
  app.put('/messages/arrived', async (c) => {
    const user = c.get('user');
    const { coupleId } = await requirePaired(deps, user);
    await markDelivered(user.id, coupleId);
    return c.json({ ok: true });
  });

  app.put('/messages/away', (c) => {
    inChat.delete(c.get('user').id);
    return c.json({ ok: true });
  });

  /** Keeps a message in your own saved list, or takes it out. Your partner isn't told. */
  app.put('/messages/:id/saved', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `save:${user.id}`, 60, 60_000);
    const { saved } = await body(c, savedSchema);
    const row = await findMessage(c);
    if (saved) await sql`INSERT INTO saved_messages (user_id, message_id) VALUES (${user.id}, ${row.id}) ON CONFLICT DO NOTHING`;
    else await sql`DELETE FROM saved_messages WHERE user_id = ${user.id} AND message_id = ${row.id}`;
    return c.json(await answerWith(row.id, user));
  });

  app.get('/messages/saved', async (c) => {
    const user = c.get('user');
    const { coupleId } = await requirePaired(deps, user);
    const q = savedMessagesQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    const { limit, before } = q.data;
    const rows = await sql<FullMessageRow[]>`
      ${fullMessages(user.id)} JOIN saved_messages s ON s.message_id = m.id AND s.user_id = ${user.id}
      WHERE m.couple_id = ${coupleId}
      ${before ? sql`AND (s.saved_at, m.id) < (SELECT saved_at, message_id FROM saved_messages WHERE message_id = ${before} AND user_id = ${user.id})` : sql``}
      ORDER BY s.saved_at DESC, m.id DESC LIMIT ${limit + 1}`;
    const items = rows.slice(0, limit).map((r) => toMessage(r, user.id));
    const page: SavedMessagesPage = { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
    return c.json(page);
  });

  /** One reaction each per message; null takes it off. They hear about a new one on their own message. */
  app.put('/messages/:id/reaction', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `react:${user.id}`, 60, 60_000);
    const { reaction } = await body(c, reactionSchema);
    const { partner, sealed } = await requirePaired(deps, user);
    mustBeSealed(sealed, reaction);
    const row = await findMessage(c);
    if (reaction) {
      const [r] = await sql<{ is_new: boolean }[]>`
        INSERT INTO message_reactions (message_id, user_id, reaction) VALUES (${row.id}, ${user.id}, ${reaction})
        ON CONFLICT (message_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction
        RETURNING (xmax = 0) AS is_new`;
      if (r!.is_new && row.sender_user_id === partner.id) {
        await pushMessage(
          user,
          partner.id,
          row.id,
          row.voice_ms
            ? 'Reacted to your voice message'
            : row.storage_key && (!row.body || isSealed(row.body))
              ? 'Reacted to your photo'
              : isSealed(row.body)
                ? 'Reacted to your message'
                : `Reacted to “${shorten(row.body!, 60)}”`,
          { isNew: false },
        );
      }
    } else {
      await sql`DELETE FROM message_reactions WHERE message_id = ${row.id} AND user_id = ${user.id}`;
    }
    chat.changed(row.couple_id, user.id);
    return c.json(await answerWith(row.id, user));
  });

  /** Changes the text of your own message. Quiet: no notification, it just changes in the chat. */
  app.put('/messages/:id', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `edit:${user.id}`, 60, 60_000);
    const { text } = await body(c, messageEditSchema);
    const row = await findMessage(c);
    mustBeSealed((await requirePaired(deps, user)).sealed, text);
    if (row.sender_user_id !== user.id) throw new ApiError(403, 'not_yours');
    if (row.body == null || row.voice_ms != null) throw new ApiError(400, 'not_text');
    await sql`UPDATE messages SET body = ${text}, edited_at = now() WHERE id = ${row.id} AND body <> ${text}`;
    await nowTrue(deps, row.couple_id, row.id);
    chat.changed(row.couple_id, user.id);
    return c.json(await answerWith(row.id, user));
  });

  app.delete('/messages/:id', async (c) => {
    const row = await findMessage(c);
    if (row.sender_user_id !== c.get('user').id) throw new ApiError(403, 'not_yours');
    await sql`DELETE FROM messages WHERE id = ${row.id}`;
    chat.changed(row.couple_id, row.sender_user_id);
    await deleteFiles(deps, [row, ...(await dropOriginals(deps, [row.id]))]);
    return c.json({ ok: true });
  });

  app.get('/messages/:id/image', async (c) => {
    const row = await findMessage(c);
    return streamObject(deps, c, row.voice_ms == null ? row.storage_key : null);
  });
  app.get('/messages/:id/thumb', async (c) => streamObject(deps, c, (await findMessage(c)).thumb_key));

  return app;
}
