import { Hono } from 'hono';
import { answerSchema, questionQuerySchema, type DailyQuestion, type PastQuestion, type QuestionPushData } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { partnerPushTokens, requirePaired } from '../couples';
import { ApiError, body, rateLimit } from '../http';
import { questionFor } from '../questions';

type AnswerRow = { user_id: string; day: string; question: string; body: string };

/** The phone says which day it is there; anything but yesterday, today or tomorrow is a wrong clock. */
function checkDay(day: string) {
  const off = Math.abs(Date.parse(`${day}T12:00:00Z`) - Date.now());
  if (!(off < 48 * 60 * 60_000)) throw new ApiError(400, 'wrong_date');
}

/** One question a day for both. You see each other's answer once you have both answered. */
export function questionRoutes(deps: Deps) {
  const { sql } = deps;
  // Mounted behind requireAuth in app.ts.
  const app = new Hono<HonoEnv>();

  async function load(user: UserRow, coupleId: string, partnerId: string, day: string): Promise<DailyQuestion> {
    const rows = await sql<AnswerRow[]>`
      SELECT user_id, day, question, body FROM answers WHERE couple_id = ${coupleId} AND day = ${day}`;
    const mine = rows.find((r) => r.user_id === user.id)?.body ?? null;
    const theirs = rows.find((r) => r.user_id === partnerId)?.body ?? null;
    return {
      day,
      question: rows[0]?.question ?? questionFor(coupleId, day),
      mine,
      theirs: mine == null ? null : theirs,
      partnerAnswered: theirs != null,
    };
  }

  app.get('/question', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const q = questionQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    checkDay(q.data.day);
    return c.json(await load(user, coupleId, partner.id, q.data.day));
  });

  app.put('/question', async (c) => {
    const user = c.get('user');
    rateLimit(deps, c, `answer:${user.id}`, 60, 60 * 60_000);
    const { day, answer } = await body(c, answerSchema);
    checkDay(day);
    const { coupleId, partner } = await requirePaired(deps, user);
    const { saved, isNew, question } = await sql.begin(async (tx) => {
      // One at a time per couple: nobody can change an answer while the other one is being revealed.
      await tx`SELECT id FROM couples WHERE id = ${coupleId} FOR UPDATE`;
      const rows = await tx<AnswerRow[]>`SELECT user_id, day, question, body FROM answers WHERE couple_id = ${coupleId} AND day = ${day}`;
      const mine = rows.find((r) => r.user_id === user.id);
      const text = rows[0]?.question ?? questionFor(coupleId, day);
      if (mine && rows.some((r) => r.user_id === partner.id)) return { saved: mine.body === answer, isNew: false, question: text };
      await tx`
        INSERT INTO answers (couple_id, user_id, day, question, body) VALUES (${coupleId}, ${user.id}, ${day}, ${text}, ${answer})
        ON CONFLICT (couple_id, day, user_id) DO UPDATE SET body = EXCLUDED.body`;
      return { saved: true, isNew: !mine, question: text };
    });
    if (!saved) throw new ApiError(409, 'already_open');

    const result = await load(user, coupleId, partner.id, day);
    if (isNew) {
      const name = user.display_name ?? user.username;
      const data: QuestionPushData = { type: 'question' };
      const tokens = await partnerPushTokens(deps, partner.id);
      await deps.pusher.send(
        tokens.map((to) => ({
          to,
          data,
          title: result.partnerAnswered ? `${name} answered too ♡` : `${name} answered today’s question`,
          body: result.partnerAnswered ? 'Now you can see both answers' : question,
          channelId: 'default',
          priority: 'high' as const,
          ttl: 60 * 60 * 12,
        })),
      );
    }
    return c.json(result);
  });

  /** Earlier days you both answered, newest first. */
  app.get('/question/past', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const items = await sql<PastQuestion[]>`
      SELECT m.day, m.question, m.body AS mine, t.body AS theirs
      FROM answers m JOIN answers t ON t.couple_id = m.couple_id AND t.day = m.day AND t.user_id = ${partner.id}
      WHERE m.couple_id = ${coupleId} AND m.user_id = ${user.id}
      ORDER BY m.day DESC LIMIT 100`;
    return c.json({ items });
  });

  return app;
}
