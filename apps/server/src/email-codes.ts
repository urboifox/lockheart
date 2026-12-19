import { randomInt, timingSafeEqual } from 'node:crypto';
import type { Deps } from './context';
import { codeMail } from './mailer';
import { sha256 } from './security';

type Purpose = 'verify' | 'reset';
const MAX_TRIES = 5;
const hashOf = (userId: string, code: string) => sha256(`${userId}:${code}`);

/** Emails a new code. It replaces the last one for the same purpose. */
export async function sendCode(deps: Deps, user: { id: string; username: string }, purpose: Purpose, email: string) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await deps.sql`
    INSERT INTO email_codes (user_id, purpose, email, code_hash, expires_at)
    VALUES (${user.id}, ${purpose}, ${email}, ${hashOf(user.id, code)}, now() + interval '15 minutes')
    ON CONFLICT (user_id, purpose) DO UPDATE
      SET email = EXCLUDED.email, code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0`;
  await deps.mailer.send(codeMail(email, purpose, user.username, code));
}

/** The email the code was sent to if it's right, else null. Every try counts, and a right code works once. */
export async function useCode(deps: Deps, userId: string, purpose: Purpose, code: string): Promise<string | null> {
  const [row] = await deps.sql<{ code_hash: string; email: string }[]>`
    UPDATE email_codes SET attempts = attempts + 1
    WHERE user_id = ${userId} AND purpose = ${purpose} AND attempts < ${MAX_TRIES} AND expires_at > now()
    RETURNING code_hash, email`;
  if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hashOf(userId, code)))) return null;
  // Only for whoever deletes it: two requests with the same code can't both pass.
  const gone = await deps.sql`
    DELETE FROM email_codes WHERE user_id = ${userId} AND purpose = ${purpose} AND code_hash = ${row.code_hash} RETURNING user_id`;
  return gone.length ? row.email : null;
}
