import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import {
  FILLER_DATE,
  moveCheckedSchema,
  movedFieldsSchema,
  moveTextSchema,
  type MoveItem,
  type MoveNext,
  type MoveOriginals,
} from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { requirePaired } from '../couples';
import { ApiError, body } from '../http';
import { isSealedFile, isUuid, photoBodyLimit, readPhotoForm, storeSealedPhoto, streamObject } from '../photos';

const PAGE = 20;
type Files = { storage_key: string | null; thumb_key: string | null };

/** Encrypting what was sent before. One phone locks it, the other one compares; the original stays in `originals`. */
export function moveRoutes(deps: Deps) {
  const { sql } = deps;
  const app = new Hono<HonoEnv>();

  async function sealedCouple(user: UserRow) {
    const { coupleId, sealed } = await requirePaired(deps, user);
    if (!sealed) throw new ApiError(409, 'not_sealed');
    return coupleId;
  }

  /** What's still readable, a bit at a time, the newest first. */
  app.get('/move/next', async (c) => {
    const coupleId = await sealedCouple(c.get('user'));
    const open = {
      messages: sql`FROM messages m WHERE m.couple_id = ${coupleId} AND (
        (m.body IS NOT NULL AND m.body NOT LIKE 'e1:%') OR (m.storage_key IS NOT NULL AND m.storage_key NOT LIKE '%.sealed')
        OR EXISTS (SELECT 1 FROM message_reactions r WHERE r.message_id = m.id AND r.reaction NOT LIKE 'e1:%'))`,
      drawings: sql`FROM drawings d WHERE d.couple_id = ${coupleId} AND d.deleted_at IS NULL AND d.storage_key NOT LIKE '%.sealed'`,
      moments: sql`FROM moments WHERE couple_id = ${coupleId} AND title NOT LIKE 'e1:%'`,
      todos: sql`FROM todos WHERE couple_id = ${coupleId} AND title NOT LIKE 'e1:%'`,
      answers: sql`FROM answers WHERE couple_id = ${coupleId} AND body NOT LIKE 'e1:%'`,
      countdown: sql`FROM couples WHERE id = ${coupleId} AND countdown_label IS NOT NULL AND countdown_label NOT LIKE 'e1:%'`,
    };
    const items: MoveItem[] = [
      ...(await sql<MoveItem[]>`
        SELECT 'message' AS kind, id AS item, sender_user_id AS "by", body AS text, voice_wave AS wave, voice_ms IS NOT NULL AS voice,
          storage_key IS NOT NULL AS file, width, height,
          (SELECT jsonb_agg(jsonb_build_object('by', r.user_id, 'reaction', r.reaction)) FROM message_reactions r WHERE r.message_id = m.id) AS reactions
        ${open.messages} ORDER BY m.created_at DESC LIMIT ${PAGE}`),
      ...(await sql<MoveItem[]>`
        SELECT 'drawing' AS kind, id AS item, sender_user_id AS "by", true AS file, width, height ${open.drawings} ORDER BY created_at DESC LIMIT ${PAGE}`),
      ...(await sql<MoveItem[]>`
        SELECT 'moment' AS kind, id AS item, title AS text, date, color, storage_key IS NOT NULL AS file, width, height ${open.moments} LIMIT ${PAGE}`),
      ...(await sql<MoveItem[]>`SELECT 'todo' AS kind, id AS item, title AS text ${open.todos} LIMIT ${PAGE}`),
      ...(await sql<
        MoveItem[]
      >`SELECT 'answer' AS kind, day || '/' || user_id AS item, user_id AS "by", body AS text ${open.answers} LIMIT ${PAGE}`),
      ...(await sql<MoveItem[]>`SELECT 'countdown' AS kind, '' AS item, countdown_label AS text ${open.countdown}`),
    ];
    const counts = await Promise.all(Object.values(open).map((from) => sql<{ n: number }[]>`SELECT count(*)::int AS n ${from}`));
    const next: MoveNext = { items, left: counts.reduce((sum, [row]) => sum + row!.n, 0) };
    return c.json(next);
  });

  /** Multipart: the locked version of one item. The readable one is kept as it was, and its files too. */
  app.post('/move/:kind/:item', photoBodyLimit, async (c) => {
    const user = c.get('user');
    const coupleId = await sealedCouple(user);
    const { kind, item } = c.req.param();
    if (!['message', 'drawing', 'moment'].includes(kind) || !isUuid(item)) throw new ApiError(404, 'not_found');
    const { fields, image } = await readPhotoForm(c);
    const sent = movedFieldsSchema.safeParse(fields);
    if (!sent.success) throw new ApiError(400, 'validation_failed', sent.error.issues);
    const { text = null, reactions } = sent.data;

    const table = sql(kind === 'message' ? 'messages' : kind === 'drawing' ? 'drawings' : 'moments');
    const [found] = await sql<{ voice: boolean; storage_key: string | null }[]>`
      SELECT storage_key, ${kind === 'message' ? sql`voice_ms IS NOT NULL` : sql`false`} AS voice FROM ${table} WHERE id = ${item} AND couple_id = ${coupleId}`;
    if (!found) throw new ApiError(404, 'not_found');

    const hasFile = !!found.storage_key && !found.storage_key.endsWith('.sealed');
    if (hasFile !== !!image || (image && !isSealedFile(image))) throw new ApiError(400, 'incomplete');
    let files: Files | null = null;
    if (image) {
      const path = `couples/${coupleId}/moved/${item}-${randomUUID().slice(0, 8)}`;
      files = found.voice
        ? { storage_key: await deps.storage.put(`${path}.sealed`, image, 'application/octet-stream'), thumb_key: null }
        : await storeSealedPhoto(deps, path, image, fields);
    }

    await sql.begin(async (tx) => {
      const [row] = await tx<{ body?: string | null; title?: string; voice_ms?: number | null; storage_key: string | null }[]>`
        SELECT * FROM ${table} WHERE id = ${item} AND couple_id = ${coupleId} FOR UPDATE`;
      if (!row || row.storage_key !== found.storage_key) throw new ApiError(409, 'changed');
      // Everything readable needs its locked version, or it would be lost from the chat.
      const needsText = kind === 'moment' || (kind === 'message' && (row.body != null || row.voice_ms != null));
      if (needsText !== (text != null)) throw new ApiError(400, 'incomplete');
      const before =
        kind === 'message'
          ? await tx<{ user_id: string; reaction: string }[]>`SELECT user_id, reaction FROM message_reactions WHERE message_id = ${item}`
          : [];
      if (before.some((r) => !reactions.some((n) => n.by === r.user_id))) throw new ApiError(409, 'changed');

      await tx`
        INSERT INTO originals (couple_id, kind, item, was, moved_by)
        SELECT ${coupleId}, ${kind}, ${item}, to_jsonb(t) || ${sql.json({ reactions: [...before] })}, ${user.id} FROM ${table} t WHERE id = ${item}
        ON CONFLICT DO NOTHING`;
      if (files) await tx`UPDATE ${table} SET storage_key = ${files.storage_key}, thumb_key = ${files.thumb_key} WHERE id = ${item}`;
      if (kind === 'message') {
        await tx`UPDATE messages SET body = ${text}, voice_wave = NULL WHERE id = ${item}`;
        for (const r of reactions)
          await tx`UPDATE message_reactions SET reaction = ${r.reaction} WHERE message_id = ${item} AND user_id = ${r.by}`;
      }
      if (kind === 'moment') await tx`UPDATE moments SET title = ${text}, date = ${FILLER_DATE}, color = NULL WHERE id = ${item}`;
    });
    return c.json({ ok: true });
  });

  /** The same for what's only a line of text. */
  app.put('/move/text', async (c) => {
    const user = c.get('user');
    const coupleId = await sealedCouple(user);
    const { kind, item, text } = await body(c, moveTextSchema);
    const [day, by] = item.split('/');
    const where = {
      todo: () => ({
        from: sql`todos t WHERE id = ${item} AND couple_id = ${coupleId}`,
        set: sql`UPDATE todos SET title = ${text} WHERE id = ${item}`,
      }),
      answer: () => ({
        from: sql`answers t WHERE couple_id = ${coupleId} AND day = ${day!} AND user_id = ${by!}`,
        set: sql`UPDATE answers SET body = ${text} WHERE couple_id = ${coupleId} AND day = ${day!} AND user_id = ${by!}`,
      }),
      countdown: () => ({
        from: sql`(SELECT countdown_label FROM couples WHERE id = ${coupleId}) t WHERE true`,
        set: sql`UPDATE couples SET countdown_label = ${text} WHERE id = ${coupleId}`,
      }),
    }[kind]();
    await sql.begin(async (tx) => {
      const kept = await tx`
        INSERT INTO originals (couple_id, kind, item, was, moved_by) SELECT ${coupleId}, ${kind}, ${item}, to_jsonb(t), ${user.id} FROM ${where.from}
        ON CONFLICT DO NOTHING RETURNING item`;
      if (!kept.length) throw new ApiError(404, 'not_found');
      await tx`${where.set}`;
    });
    return c.json({ ok: true });
  });

  /** What the other phone moved, next to how it is now: for comparing. */
  app.get('/move/originals', async (c) => {
    const user = c.get('user');
    const coupleId = await sealedCouple(user);
    const rows = await sql<MoveOriginals['items']>`
      SELECT o.kind, o.item, o.was, CASE o.kind
          WHEN 'message' THEN (SELECT to_jsonb(m) || jsonb_build_object('reactions', (SELECT jsonb_agg(to_jsonb(r)) FROM message_reactions r WHERE r.message_id = m.id)) FROM messages m WHERE m.id::text = o.item)
          WHEN 'drawing' THEN (SELECT to_jsonb(d) FROM drawings d WHERE d.id::text = o.item)
          WHEN 'moment' THEN (SELECT to_jsonb(d) FROM moments d WHERE d.id::text = o.item)
          WHEN 'todo' THEN (SELECT to_jsonb(d) FROM todos d WHERE d.id::text = o.item)
          WHEN 'answer' THEN (SELECT to_jsonb(d) FROM answers d WHERE d.couple_id = o.couple_id AND d.day || '/' || d.user_id = o.item)
          WHEN 'countdown' THEN (SELECT jsonb_build_object('countdown_label', countdown_label) FROM couples WHERE id = o.couple_id) END AS now
      FROM originals o WHERE o.couple_id = ${coupleId} AND o.checked_by IS NULL AND o.moved_by IS DISTINCT FROM ${user.id}
      ORDER BY o.moved_at LIMIT ${PAGE}`;
    const [count] = await sql<{ mine: number; theirs: number }[]>`
      SELECT count(*) FILTER (WHERE moved_by IS DISTINCT FROM ${user.id})::int AS mine, count(*) FILTER (WHERE moved_by = ${user.id})::int AS theirs
      FROM originals WHERE couple_id = ${coupleId} AND checked_by IS NULL`;
    const page: MoveOriginals = { items: [...rows], left: count!.mine, leftForPartner: count!.theirs };
    return c.json(page);
  });

  app.get('/move/file/:kind/:item', async (c) => {
    const coupleId = await sealedCouple(c.get('user'));
    const { kind, item } = c.req.param();
    const [row] = await sql<{ key: string | null }[]>`
      SELECT was->>'storage_key' AS key FROM originals WHERE couple_id = ${coupleId} AND kind = ${kind} AND item = ${item}`;
    return streamObject(deps, c, row?.key ?? null);
  });

  /** The same on both sides: checked. Not the same: the readable one goes back in its place. */
  app.put('/move/checked', async (c) => {
    const user = c.get('user');
    const coupleId = await sealedCouple(user);
    const { kind, item, same } = await body(c, moveCheckedSchema);
    const mine = sql`couple_id = ${coupleId} AND kind = ${kind} AND item = ${item}`;
    if (same) {
      await sql`UPDATE originals SET checked_by = ${user.id} WHERE ${mine} AND moved_by IS DISTINCT FROM ${user.id}`;
      return c.json({ ok: true });
    }
    const [row] = await sql<
      { was: Record<string, unknown> & { reactions?: { user_id: string; reaction: string }[] } }[]
    >`SELECT was FROM originals WHERE ${mine}`;
    if (!row) throw new ApiError(404, 'not_found');
    const was = row.was as Record<string, string>;
    await sql.begin(async (tx) => {
      if (kind === 'message') {
        await tx`UPDATE messages m SET body = o.body, voice_wave = o.voice_wave, storage_key = o.storage_key, thumb_key = o.thumb_key
          FROM jsonb_populate_record(null::messages, (SELECT was FROM originals WHERE ${mine})) o WHERE m.id = ${item}`;
        for (const r of row.was.reactions ?? [])
          await tx`UPDATE message_reactions SET reaction = ${r.reaction} WHERE message_id = ${item} AND user_id = ${r.user_id}`;
      } else if (kind === 'drawing')
        await tx`UPDATE drawings SET storage_key = ${was.storage_key!}, thumb_key = ${was.thumb_key!} WHERE id = ${item}`;
      else if (kind === 'moment')
        await tx`UPDATE moments SET title = ${was.title!}, date = ${was.date!}, color = ${was.color ?? null}, storage_key = ${was.storage_key ?? null}, thumb_key = ${was.thumb_key ?? null} WHERE id = ${item}`;
      else if (kind === 'todo') await tx`UPDATE todos SET title = ${was.title!} WHERE id = ${item}`;
      else if (kind === 'answer')
        await tx`UPDATE answers SET body = ${was.body!} WHERE couple_id = ${coupleId} AND day = ${was.day!} AND user_id = ${was.user_id!}`;
      else await tx`UPDATE couples SET countdown_label = ${was.countdown_label!} WHERE id = ${coupleId}`;
      await tx`DELETE FROM originals WHERE ${mine}`;
    });
    return c.json({ ok: true });
  });

  return app;
}
