import { Hono } from 'hono';
import { countdownSchema, deleteAccountSchema, togetherSchema, locationSchema, pairJoinSchema, pushTokenSchema, updateMeSchema } from '@lockheart/shared';
import type { CoupleInfo } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { daysUntil, haversineKm } from '../geo';
import { ApiError, body, toMe } from '../http';
import { newPairCode, verifyPassword } from '../security';

/** Partner widgets refresh when someone moves at least this far (km). */
const MOVE_NOTIFY_KM = 0.25;

export async function coupleMembers(deps: Deps, coupleId: string) {
  return deps.sql<UserRow[]>`
    SELECT id, username, display_name, couple_id, last_lat, last_lng, location_updated_at
    FROM users WHERE couple_id = ${coupleId} ORDER BY created_at`;
}

/** Deletes a couple with no members left, including its images in storage. */
async function deleteCoupleIfEmpty(deps: Deps, coupleId: string) {
  const [{ n } = { n: 0 }] = await deps.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE couple_id = ${coupleId}`;
  if (n > 0) return;
  const files = await deps.sql<{ storage_key: string; thumb_key: string }[]>`
    SELECT storage_key, thumb_key FROM drawings WHERE couple_id = ${coupleId} AND deleted_at IS NULL`;
  await deps.sql`DELETE FROM couples WHERE id = ${coupleId}`;
  for (const f of files) {
    await deps.storage.delete(f.storage_key).catch(() => {});
    await deps.storage.delete(f.thumb_key).catch(() => {});
  }
}

export function meRoutes(deps: Deps) {
  const { sql } = deps;
  // Mounted behind requireAuth in app.ts.
  const app = new Hono<HonoEnv>();

  /**
   * Deletes the account and everything it sent: its drawings (and their image files), its taps,
   * its sessions. The partner keeps the drawings they sent. Required by Google Play.
   */
  app.delete('/me', async (c) => {
    const user = c.get('user');
    const { password } = await body(c, deleteAccountSchema);
    const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!row || !(await verifyPassword(row.password_hash, password))) throw new ApiError(401, 'invalid_credentials');

    const files = await sql<{ storage_key: string; thumb_key: string }[]>`
      DELETE FROM drawings WHERE sender_user_id = ${user.id} RETURNING storage_key, thumb_key`;
    await sql`DELETE FROM taps WHERE sender_user_id = ${user.id}`;
    await sql`DELETE FROM users WHERE id = ${user.id}`; // sessions cascade
    if (user.couple_id) await deleteCoupleIfEmpty(deps, user.couple_id);
    for (const f of files) {
      await deps.storage.delete(f.storage_key).catch(() => {});
      await deps.storage.delete(f.thumb_key).catch(() => {});
    }
    return c.json({ ok: true });
  });

  app.get('/me', async (c) => {
    const user = c.get('user');
    const members = user.couple_id ? await coupleMembers(deps, user.couple_id) : [];
    return c.json(toMe(user, members.length >= 2));
  });

  app.put('/me', async (c) => {
    const input = await body(c, updateMeSchema);
    const user = c.get('user');
    await sql`UPDATE users SET display_name = ${input.displayName || null} WHERE id = ${user.id}`;
    const members = user.couple_id ? await coupleMembers(deps, user.couple_id) : [];
    return c.json(toMe({ ...user, display_name: input.displayName || null }, members.length >= 2));
  });

  /**
   * Registers this phone's Expo push token on the current session. A phone has one session:
   * any other session holding the same push token (an older sign-in on this phone) is removed.
   */
  app.put('/me/push-token', async (c) => {
    const { token, tapChannel } = await body(c, pushTokenSchema);
    const sessionId = c.get('sessionId');
    await sql.begin(async (tx) => {
      if (token) await tx`DELETE FROM sessions WHERE expo_push_token = ${token} AND id <> ${sessionId}`;
      await tx`UPDATE sessions SET expo_push_token = ${token}, tap_channel = ${tapChannel ?? null} WHERE id = ${sessionId}`;
    });
    return c.json({ ok: true });
  });

  app.put('/me/location', async (c) => {
    const { lat, lng } = await body(c, locationSchema);
    const user = c.get('user');
    await sql`
      UPDATE users SET last_lat = ${lat}, last_lng = ${lng}, location_updated_at = now()
      WHERE id = ${user.id}`;
    // Tell the partner's phone to refresh its distance widget, but only when the move is noticeable.
    const moved =
      user.last_lat == null || user.last_lng == null || haversineKm(user.last_lat, user.last_lng, lat, lng) >= MOVE_NOTIFY_KM;
    if (moved && user.couple_id) await notifyCoupleUpdated(user.couple_id, user.id);
    return c.json({ ok: true });
  });

  // ---------- Pairing ----------

  /** Creates (or returns the existing) pair code for a user who isn't paired yet. */
  app.post('/pair/create', async (c) => {
    const user = c.get('user');
    if (user.couple_id) {
      const members = await coupleMembers(deps, user.couple_id);
      if (members.length >= 2) throw new ApiError(409, 'already_paired');
      const [existing] = await sql<{ pair_code: string | null }[]>`
        SELECT pair_code FROM couples WHERE id = ${user.couple_id}`;
      if (existing?.pair_code) return c.json({ code: existing.pair_code });
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newPairCode();
      try {
        await sql.begin(async (tx) => {
          if (user.couple_id) {
            await tx`UPDATE couples SET pair_code = ${code} WHERE id = ${user.couple_id}`;
          } else {
            const [couple] = await tx<{ id: string }[]>`
              INSERT INTO couples (pair_code) VALUES (${code}) RETURNING id`;
            await tx`UPDATE users SET couple_id = ${couple!.id} WHERE id = ${user.id}`;
          }
        });
        return c.json({ code }, 201);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') continue; // code collision, retry
        throw err;
      }
    }
    throw new Error('Could not allocate a pair code');
  });

  app.post('/pair/join', async (c) => {
    const user = c.get('user');
    const { code } = await body(c, pairJoinSchema);
    const previousCouple = user.couple_id;

    const coupleId = await sql.begin(async (tx) => {
      const [couple] = await tx<{ id: string }[]>`
        SELECT id FROM couples WHERE pair_code = ${code} FOR UPDATE`;
      if (!couple) throw new ApiError(404, 'code_not_found');
      if (couple.id === previousCouple) throw new ApiError(409, 'own_code');
      const members = await tx<{ id: string }[]>`SELECT id FROM users WHERE couple_id = ${couple.id} FOR UPDATE`;
      if (members.length >= 2) throw new ApiError(409, 'couple_full');
      if (previousCouple) {
        const [{ n } = { n: 0 }] = await tx<{ n: number }[]>`
          SELECT count(*)::int AS n FROM users WHERE couple_id = ${previousCouple}`;
        if (n >= 2) throw new ApiError(409, 'already_paired');
      }
      await tx`UPDATE users SET couple_id = ${couple.id} WHERE id = ${user.id}`;
      await tx`UPDATE couples SET pair_code = NULL WHERE id = ${couple.id}`;
      return couple.id;
    });
    // The joiner may have had their own unused code waiting; drop it.
    if (previousCouple && previousCouple !== coupleId) await deleteCoupleIfEmpty(deps, previousCouple);

    const [partner] = (await coupleMembers(deps, coupleId)).filter((m) => m.id !== user.id);
    if (partner) {
      const tokens = await sql<{ expo_push_token: string }[]>`
        SELECT expo_push_token FROM sessions WHERE user_id = ${partner.id} AND expo_push_token IS NOT NULL`;
      await deps.pusher.send(
        tokens.map((t) => ({ to: t.expo_push_token, data: { type: 'paired' }, priority: 'high' as const })),
      );
    }
    return c.json(toMe({ ...user, couple_id: coupleId }, true));
  });

  app.post('/pair/leave', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) return c.json(toMe(user, false));
    await sql`UPDATE users SET couple_id = NULL WHERE id = ${user.id}`;
    await deleteCoupleIfEmpty(deps, user.couple_id);
    return c.json(toMe({ ...user, couple_id: null }, false));
  });

  // ---------- Couple ----------

  app.get('/couple', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const [couple] = await sql<
      { id: string; pair_code: string | null; countdown_date: string | null; countdown_label: string | null; together_since: string | null }[]
    >`SELECT id, pair_code, countdown_date, countdown_label, together_since FROM couples WHERE id = ${user.couple_id}`;
    if (!couple) throw new ApiError(404, 'not_paired');
    const members = await coupleMembers(deps, couple.id);
    const me = members.find((m) => m.id === user.id)!;
    const partner = members.find((m) => m.id !== user.id) ?? null;

    let distanceKm: number | null = null;
    if (partner && me.last_lat != null && me.last_lng != null && partner.last_lat != null && partner.last_lng != null) {
      distanceKm = Math.round(haversineKm(me.last_lat, me.last_lng, partner.last_lat, partner.last_lng) * 10) / 10;
    }
    const info: CoupleInfo = {
      id: couple.id,
      pairCode: partner ? null : couple.pair_code,
      partner: partner
        ? {
            id: partner.id,
            displayName: partner.display_name,
            username: partner.username,
            locationUpdatedAt: partner.location_updated_at?.toISOString() ?? null,
          }
        : null,
      distanceKm,
      countdown: {
        date: couple.countdown_date,
        label: couple.countdown_label,
        daysLeft: couple.countdown_date ? daysUntil(couple.countdown_date) : null,
      },
      togetherSince: couple.together_since,
    };
    return c.json(info);
  });

  app.put('/couple/countdown', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const input = await body(c, countdownSchema);
    await sql`
      UPDATE couples SET countdown_date = ${input.date}, countdown_label = ${input.label || null}
      WHERE id = ${user.couple_id}`;
    await notifyCoupleUpdated(user.couple_id, user.id);
    return c.json({ ok: true });
  });

  app.put('/couple/together', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const input = await body(c, togetherSchema);
    await sql`UPDATE couples SET together_since = ${input.date} WHERE id = ${user.couple_id}`;
    await notifyCoupleUpdated(user.couple_id, user.id);
    return c.json({ ok: true });
  });

  /** Lets the partner's app and widgets refresh. */
  async function notifyCoupleUpdated(coupleId: string, userId: string) {
    const tokens = await sql<{ expo_push_token: string }[]>`
      SELECT s.expo_push_token FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE u.couple_id = ${coupleId} AND u.id <> ${userId} AND s.expo_push_token IS NOT NULL`;
    await deps.pusher.send(
      tokens.map((t) => ({ to: t.expo_push_token, data: { type: 'couple_updated' }, priority: 'normal' as const })),
    );
  }

  return app;
}
