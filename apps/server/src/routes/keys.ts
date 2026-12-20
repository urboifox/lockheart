import { Hono } from 'hono';
import { askKeySchema, helloSchema, keysCreateSchema, phoneKeySchema, type HelloHex, type KeyBox, type KeysInfo } from '@lockheart/shared';
import type { Deps, HonoEnv } from '../context';
import { requirePaired } from '../couples';
import { ApiError, body, rateLimit } from '../http';

/**
 * Passes the couple's key around without being able to open it (ENCRYPTION.md). The phones don't trust anything that
 * comes from here: they check it themselves, and the two people compare six digits.
 */
export function keyRoutes(deps: Deps) {
  const { sql } = deps;
  const app = new Hono<HonoEnv>();

  app.use('/keys/*', async (c, next) => {
    if (c.req.method !== 'GET') rateLimit(deps, c, `keys:${c.get('user').id}`, 60, 10 * 60_000);
    await next();
  });

  app.get('/keys', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const [[couple], phones, boxes, [handover], [old]] = await Promise.all([
      sql<{ key_version: number; key_roster: string | null; key_intro: string | null; sealed: boolean }[]>`
        SELECT key_version, key_roster, key_intro, sealed_at IS NOT NULL AS sealed FROM couples WHERE id = ${coupleId}`,
      sql<{ id: string; key_open: string | null }[]>`SELECT id, key_open FROM users WHERE couple_id = ${coupleId}`,
      sql<KeyBox[]>`SELECT key_to AS "to", key_from AS "from", box FROM key_boxes WHERE couple_id = ${coupleId}`,
      sql<{ asker: string; promise: string; answer: HelloHex | null; shown: HelloHex | null }[]>`
        SELECT asker, promise, answer, shown FROM key_handovers
        WHERE couple_id = ${coupleId} AND created_at > now() - interval '15 minutes'`,
      sql<{ readable: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM messages WHERE couple_id = ${coupleId} AND COALESCE(body, '') NOT LIKE 'e1:%' AND COALESCE(storage_key, '') NOT LIKE '%.sealed')
          OR EXISTS (SELECT 1 FROM drawings WHERE couple_id = ${coupleId} AND deleted_at IS NULL AND storage_key NOT LIKE '%.sealed')
          OR EXISTS (SELECT 1 FROM moments WHERE couple_id = ${coupleId} AND title NOT LIKE 'e1:%')
          OR EXISTS (SELECT 1 FROM todos WHERE couple_id = ${coupleId} AND title NOT LIKE 'e1:%')
          OR EXISTS (SELECT 1 FROM answers WHERE couple_id = ${coupleId} AND body NOT LIKE 'e1:%') AS readable`,
    ]);
    const openOf = (id: string) => phones.find((p) => p.id === id)?.key_open ?? null;
    const info: KeysInfo = {
      version: couple!.key_version,
      mine: openOf(user.id),
      partner: openOf(partner.id),
      sealed: couple!.sealed,
      readable: old!.readable,
      boxes: [...boxes],
      roster: couple!.key_roster,
      intro: couple!.key_intro,
      handover: handover
        ? { mine: handover.asker === user.id, promise: handover.promise, answer: handover.answer, shown: handover.shown }
        : null,
    };
    return c.json(info);
  });

  app.put('/keys/phone', async (c) => {
    const user = c.get('user');
    const { open } = await body(c, phoneKeySchema);
    await requirePaired(deps, user);
    await sql`UPDATE users SET key_open = ${open} WHERE id = ${user.id}`;
    return c.json({ ok: true });
  });

  /** "I need the key": takes the place of an older one of mine, or of one that ran out. */
  app.post('/keys/handover', async (c) => {
    const user = c.get('user');
    const { promise } = await body(c, askKeySchema);
    const { coupleId } = await requirePaired(deps, user);
    const [row] = await sql`
      INSERT INTO key_handovers (couple_id, asker, promise) VALUES (${coupleId}, ${user.id}, ${promise})
      ON CONFLICT (couple_id) DO UPDATE SET asker = EXCLUDED.asker, promise = EXCLUDED.promise, answer = NULL, shown = NULL, created_at = now()
      WHERE key_handovers.asker = EXCLUDED.asker OR key_handovers.created_at <= now() - interval '15 minutes'
      RETURNING couple_id`;
    if (!row) throw new ApiError(409, 'partner_asked');
    return c.json({ ok: true }, 201);
  });

  /** The other phone's half first, then the asker's. Each only once. */
  app.put('/keys/handover', async (c) => {
    const user = c.get('user');
    const hello = await body(c, helloSchema);
    const { coupleId } = await requirePaired(deps, user);
    const value = sql.json(hello);
    const [row] = await sql`
      UPDATE key_handovers SET
        answer = CASE WHEN asker = ${user.id} THEN answer ELSE ${value} END,
        shown = CASE WHEN asker = ${user.id} THEN ${value} ELSE shown END
      WHERE couple_id = ${coupleId} AND created_at > now() - interval '15 minutes'
        AND CASE WHEN asker = ${user.id} THEN answer IS NOT NULL AND shown IS NULL ELSE answer IS NULL END
      RETURNING couple_id`;
    if (!row) throw new ApiError(409, 'handover_changed');
    return c.json({ ok: true });
  });

  app.delete('/keys/handover', async (c) => {
    const { coupleId } = await requirePaired(deps, c.get('user'));
    await sql`DELETE FROM key_handovers WHERE couple_id = ${coupleId}`;
    return c.json({ ok: true });
  });

  /** Both phones have the key: from now on only locked content. There's no way back. */
  app.post('/keys/seal', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const [row] = await sql`
      UPDATE couples SET sealed_at = COALESCE(sealed_at, now()) WHERE id = ${coupleId} AND 2 = (
        SELECT count(*) FROM users u JOIN key_boxes b ON b.couple_id = ${coupleId} AND b.key_to = u.key_open
        WHERE u.id IN (${user.id}, ${partner.id}) AND u.couple_id = ${coupleId})
      RETURNING id`;
    if (!row) throw new ApiError(409, 'keys_missing');
    return c.json({ ok: true });
  });

  app.post('/keys', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `keys:${user.id}`, 60, 10 * 60_000);
    const { base, boxes, roster, intro } = await body(c, keysCreateSchema);
    const { coupleId } = await requirePaired(deps, user);
    await sql.begin(async (tx) => {
      const [row] = await tx`
        UPDATE couples SET key_version = ${base + 1}, key_roster = ${roster}, key_intro = ${intro}
        WHERE id = ${coupleId} AND key_version = ${base} RETURNING id`;
      if (!row) throw new ApiError(409, 'keys_changed');
      await tx`DELETE FROM key_boxes WHERE couple_id = ${coupleId}`;
      for (const { to, from, box } of boxes)
        await tx`INSERT INTO key_boxes (couple_id, key_to, key_from, box) VALUES (${coupleId}, ${to}, ${from}, ${box})`;
      await tx`DELETE FROM key_handovers WHERE couple_id = ${coupleId}`;
    });
    return c.json({ version: base + 1 }, 201);
  });

  return app;
}
