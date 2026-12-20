import { Hono } from 'hono';
import {
  answerSchema,
  isoDateSchema,
  pastQuestionsQuerySchema,
  questionQuerySchema,
  saveAnswersSchema,
  type DailyQuestion,
  type PastQuestion,
  type PastQuestionsPage,
  type QuestionPushData,
} from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { mustBeSealed, nowTrue, partnerPushTokens, requirePaired } from '../couples';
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
    const [kept] = await sql`SELECT 1 FROM saved_answers WHERE couple_id = ${coupleId} AND day = ${day}`;
    const mine = rows.find((r) => r.user_id === user.id)?.body ?? null;
    const theirs = rows.find((r) => r.user_id === partnerId)?.body ?? null;
    return {
      day,
      question: rows[0]?.question ?? questionFor(coupleId, day),
      mine,
      theirs: mine == null ? null : theirs,
      partnerAnswered: theirs != null,
      saved: !!kept,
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
    const { coupleId, partner, sealed } = await requirePaired(deps, user);
    mustBeSealed(sealed, answer);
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
    await nowTrue(deps, coupleId, `${day}/${user.id}`);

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

  /** Days you both answered, newest first. A day only one of you (or nobody) answered never shows up. */
  app.get('/question/past', async (c) => {
    const user = c.get('user');
    const { coupleId, partner } = await requirePaired(deps, user);
    const q = pastQuestionsQuerySchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'validation_failed', q.error.issues);
    const { before, saved, limit } = q.data;
    const both = sql`
      SELECT m.day, m.question, m.body AS mine, t.body AS theirs, s.day IS NOT NULL AS saved
      FROM answers m
      JOIN answers t ON t.couple_id = m.couple_id AND t.day = m.day AND t.user_id = ${partner.id}
      LEFT JOIN saved_answers s ON s.couple_id = m.couple_id AND s.day = m.day
      WHERE m.couple_id = ${coupleId} AND m.user_id = ${user.id}`;
    const [rows, [count]] = await Promise.all([
      sql<PastQuestion[]>`
        SELECT * FROM (${both}) b
        WHERE true ${before ? sql`AND day < ${before}` : sql``} ${saved ? sql`AND saved` : sql``}
        ORDER BY day DESC LIMIT ${limit + 1}`,
      sql<{ total: number; saved: number }[]>`SELECT count(*)::int AS total, count(*) FILTER (WHERE saved)::int AS saved FROM (${both}) b`,
    ]);
    const items = rows.slice(0, limit);
    const page: PastQuestionsPage = {
      items,
      nextBefore: rows.length > limit ? items[items.length - 1]!.day : null,
      total: count!.total,
      savedTotal: count!.saved,
    };
    return c.json(page);
  });

  /** Keeps a day's answers as a favorite, for both of you. */
  app.put('/question/:day/saved', async (c) => {
    const user = c.get('user');
    const { coupleId } = await requirePaired(deps, user);
    const day = isoDateSchema.safeParse(c.req.param('day'));
    if (!day.success) throw new ApiError(404, 'not_found');
    const { saved } = await body(c, saveAnswersSchema);
    if (saved) {
      const [row] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM answers WHERE couple_id = ${coupleId} AND day = ${day.data}`;
      if (row!.n < 2) throw new ApiError(404, 'not_found');
      await sql`INSERT INTO saved_answers (couple_id, day) VALUES (${coupleId}, ${day.data}) ON CONFLICT DO NOTHING`;
    } else {
      await sql`DELETE FROM saved_answers WHERE couple_id = ${coupleId} AND day = ${day.data}`;
    }
    return c.json({ ok: true });
  });

  return app;
}
