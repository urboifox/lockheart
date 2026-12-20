import { Hono } from 'hono';
import { z } from 'zod';
import {
  countdownSchema,
  deleteAccountSchema,
  togetherSchema,
  locationSchema,
  placeSchema,
  pairJoinSchema,
  pushTokenSchema,
  setEmailSchema,
  updateMeSchema,
  verifyEmailSchema,
} from '@lockheart/shared';
import type { CoupleInfo } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import {
  coupleMembers,
  deleteFiles,
  dropOriginals,
  mustBeSealed,
  nowTrue,
  notifyCoupleUpdated,
  toStatus,
  type StoredFiles,
} from '../couples';
import { daysUntil, haversineKm } from '../geo';
import { sendCode, useCode } from '../email-codes';
import { ApiError, body, rateLimit, toMe } from '../http';
import { emailChangedMail } from '../mailer';
import { newPairCode, verifyPassword } from '../security';

/** Partner widgets refresh when someone moves at least this far (km). */
const MOVE_NOTIFY_KM = 0.25;

/** Deletes a couple with no members left, including its images in storage. */
async function deleteCoupleIfEmpty(deps: Deps, coupleId: string) {
  const [{ n } = { n: 0 }] = await deps.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE couple_id = ${coupleId}`;
  if (n > 0) return;
  const files = await deps.sql<StoredFiles[]>`
    SELECT storage_key, thumb_key FROM drawings WHERE couple_id = ${coupleId} AND deleted_at IS NULL
    UNION ALL SELECT storage_key, thumb_key FROM moments WHERE couple_id = ${coupleId}
    UNION ALL SELECT storage_key, thumb_key FROM messages WHERE couple_id = ${coupleId}
    UNION ALL SELECT was->>'storage_key', was->>'thumb_key' FROM originals WHERE couple_id = ${coupleId}`;
  await deps.sql`DELETE FROM couples WHERE id = ${coupleId}`;
  await deleteFiles(deps, files);
}

export function meRoutes(deps: Deps) {
  const { sql } = deps;
  // Mounted behind requireAuth in app.ts.
  const app = new Hono<HonoEnv>();

  /**
   * Deletes the account and everything it sent: its drawings, board photos and messages (and their
   * image files), its list entries, its taps, its sessions. The partner keeps the drawings they sent. Required by Google Play.
   */
  app.delete('/me', async (c) => {
    const user = c.get('user');
    const { password } = await body(c, deleteAccountSchema);
    const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!row || !(await verifyPassword(row.password_hash, password))) throw new ApiError(401, 'invalid_credentials');

    const gone = await sql<{ id: string }[]>`
      SELECT id::text FROM drawings WHERE sender_user_id = ${user.id} UNION ALL SELECT id::text FROM moments WHERE created_by = ${user.id}
      UNION ALL SELECT id::text FROM messages WHERE sender_user_id = ${user.id} UNION ALL SELECT id::text FROM todos WHERE created_by = ${user.id}
      UNION ALL SELECT day || '/' || user_id FROM answers WHERE user_id = ${user.id}`;
    const files: StoredFiles[] = [
      ...(await dropOriginals(
        deps,
        gone.map((g) => g.id),
      )),
      ...(await sql<StoredFiles[]>`DELETE FROM drawings WHERE sender_user_id = ${user.id} RETURNING storage_key, thumb_key`),
      ...(await sql<StoredFiles[]>`DELETE FROM moments WHERE created_by = ${user.id} RETURNING storage_key, thumb_key`),
      ...(await sql<StoredFiles[]>`DELETE FROM messages WHERE sender_user_id = ${user.id} RETURNING storage_key, thumb_key`),
    ];
    await sql`DELETE FROM todos WHERE created_by = ${user.id}`;
    await sql`DELETE FROM taps WHERE sender_user_id = ${user.id}`;
    await sql`DELETE FROM users WHERE id = ${user.id}`; // sessions cascade
    if (user.couple_id) await deleteCoupleIfEmpty(deps, user.couple_id);
    await deleteFiles(deps, files);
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

  const meNow = async (user: UserRow) => toMe(user, user.couple_id ? (await coupleMembers(deps, user.couple_id)).length >= 2 : false);

  /** Sends a code to the new email. The old one keeps working until the new one is confirmed. */
  app.put('/me/email', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `email:${user.id}`, 8, 60 * 60_000);
    const { email } = await body(c, setEmailSchema);
    if (email === user.email) return c.json(await meNow(user));
    const [taken] = await sql`SELECT 1 FROM users WHERE email = ${email}`;
    if (taken) throw new ApiError(409, 'email_taken');
    try {
      await sendCode(deps, user, 'verify', email);
    } catch (err) {
      console.error('[email] confirm code', err);
      throw new ApiError(503, 'email_failed');
    }
    return c.json(await meNow({ ...user, email_pending: email }));
  });

  app.post('/me/email/verify', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `email-code:${user.id}`, 20, 60 * 60_000);
    const { code } = await body(c, verifyEmailSchema);
    const email = await useCode(deps, user.id, 'verify', code);
    if (!email) throw new ApiError(400, 'wrong_code');
    try {
      await sql`UPDATE users SET email = ${email} WHERE id = ${user.id}`;
    } catch (err) {
      // Someone else confirmed it in the meantime.
      if ((err as { code?: string }).code === '23505') throw new ApiError(409, 'email_taken');
      throw err;
    }
    await forgetOldEmail(user);
    return c.json(await meNow({ ...user, email, email_pending: null }));
  });

  /** Takes off the email, or only the one still waiting for its code. */
  app.delete('/me/email', async (c) => {
    const user = c.get('user');
    await sql`DELETE FROM email_codes WHERE user_id = ${user.id} AND purpose = 'verify'`;
    if (user.email_pending) return c.json(await meNow({ ...user, email_pending: null }));
    await sql`UPDATE users SET email = NULL WHERE id = ${user.id}`;
    await forgetOldEmail(user);
    return c.json(await meNow({ ...user, email: null }));
  });

  /** A reset code sent to the old address stops working, and that address hears about it. */
  async function forgetOldEmail(user: UserRow) {
    if (!user.email) return;
    await sql`DELETE FROM email_codes WHERE user_id = ${user.id} AND purpose = 'reset'`;
    void deps.mailer.send(emailChangedMail(user.email, user.username)).catch((err) => console.error('[email] changed', err));
  }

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
    const user = c.get('user');
    const input = await body(c, z.union([placeSchema, locationSchema]));
    if ('place' in input) {
      // The readable one goes: from now on only the phones know.
      await sql`UPDATE users SET place = ${input.place}, last_lat = NULL, last_lng = NULL, location_updated_at = now() WHERE id = ${user.id}`;
      if (input.moved && user.couple_id) await notifyCoupleUpdated(deps, user.couple_id, user.id);
      return c.json({ ok: true });
    }
    const { lat, lng } = input;
    if (user.couple_id && (await coupleMembers(deps, user.couple_id)).some((m) => m.sealed)) throw new ApiError(409, 'must_be_sealed');
    await sql`
      UPDATE users SET last_lat = ${lat}, last_lng = ${lng}, location_updated_at = now()
      WHERE id = ${user.id}`;
    // Tell the partner's phone to refresh its distance widget, but only when the move is noticeable.
    const moved = user.last_lat == null || user.last_lng == null || haversineKm(user.last_lat, user.last_lng, lat, lng) >= MOVE_NOTIFY_KM;
    if (moved && user.couple_id) await notifyCoupleUpdated(deps, user.couple_id, user.id);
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
      await deps.pusher.send(tokens.map((t) => ({ to: t.expo_push_token, data: { type: 'paired' }, priority: 'high' as const })));
    }
    return c.json(toMe({ ...user, couple_id: coupleId }, true));
  });

  app.post('/pair/leave', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) return c.json(toMe(user, false));
    await sql`UPDATE users SET couple_id = NULL, status = NULL, status_at = NULL, chat_read_at = NULL, chat_delivered_at = NULL, key_open = NULL, place = NULL WHERE id = ${user.id}`;
    await sql`DELETE FROM key_handovers WHERE couple_id = ${user.couple_id}`;
    await deleteCoupleIfEmpty(deps, user.couple_id);
    return c.json(toMe({ ...user, couple_id: null }, false));
  });

  // ---------- Couple ----------

  app.get('/couple', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const [couple] = await sql<
      {
        id: string;
        pair_code: string | null;
        countdown_date: string | null;
        countdown_label: string | null;
        together_since: string | null;
      }[]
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
            status: toStatus(partner),
          }
        : null,
      places: { mine: me.place, partner: partner?.place ?? null },
      distanceKm,
      countdown: {
        date: couple.countdown_date,
        label: couple.countdown_label,
        daysLeft: couple.countdown_date ? daysUntil(couple.countdown_date) : null,
      },
      togetherSince: couple.together_since,
      myStatus: toStatus(me),
    };
    return c.json(info);
  });

  app.put('/couple/countdown', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const input = await body(c, countdownSchema);
    mustBeSealed(!!(await coupleMembers(deps, user.couple_id))[0]?.sealed, input.label || null);
    await sql`
      UPDATE couples SET countdown_date = ${input.date}, countdown_label = ${input.label || null}
      WHERE id = ${user.couple_id}`;
    await nowTrue(deps, user.couple_id, '');
    await notifyCoupleUpdated(deps, user.couple_id, user.id);
    return c.json({ ok: true });
  });

  app.put('/couple/together', async (c) => {
    const user = c.get('user');
    if (!user.couple_id) throw new ApiError(404, 'not_paired');
    const input = await body(c, togetherSchema);
    await sql`UPDATE couples SET together_since = ${input.date} WHERE id = ${user.couple_id}`;
    await notifyCoupleUpdated(deps, user.couple_id, user.id);
    return c.json({ ok: true });
  });

  return app;
}
