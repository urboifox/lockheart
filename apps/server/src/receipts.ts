import { randomBytes } from 'node:crypto';
import type { Sql } from './db';
import type { ChatRooms } from './chat-rooms';

const KEEP_MS = 24 * 60 * 60_000; // As long as the push itself may still arrive.

type Receipt = { userId: string; coupleId: string; messageId: string; until: number };

/**
 * Which messages reached the other phone. A message's push carries a code; the phone sends it back the moment the push
 * arrives, without a login: all it can do is mark that message, and those before it, as arrived.
 * Kept in memory. After a restart old codes do nothing, and the app reports by itself the next time it runs.
 */
export class Receipts {
  private codes = new Map<string, Receipt>();

  constructor(
    private readonly sql: Sql,
    private readonly chat: ChatRooms,
  ) {}

  /** A code for `userId`'s phone to say that it got this message. */
  give(userId: string, coupleId: string, messageId: string) {
    const now = Date.now();
    // Oldest first, so it stops at the first one that's still good.
    for (const [code, r] of this.codes) {
      if (r.until > now) break;
      this.codes.delete(code);
    }
    const code = randomBytes(18).toString('base64url');
    this.codes.set(code, { userId, coupleId, messageId, until: now + KEEP_MS });
    return code;
  }

  /** False for a code we don't know (anymore). Fine to send twice: someone can have two phones. */
  async take(code: string) {
    const r = this.codes.get(code);
    if (!r || r.until <= Date.now()) return false;
    await this.arrived(r.userId, r.coupleId, r.messageId);
    return true;
  }

  /** `userId`'s phone has what their partner sent: everything, or up to and including one message. */
  async arrived(userId: string, coupleId: string, upTo?: string) {
    const { sql } = this;
    const [row] = await sql<{ chat_read_at: Date | null; chat_delivered_at: Date }[]>`
      UPDATE users u SET chat_delivered_at = newest.at
      FROM (SELECT max(created_at) AS at FROM messages WHERE couple_id = ${coupleId} AND sender_user_id <> ${userId} ${upTo ? sql`AND id = ${upTo}` : sql``}) newest
      WHERE u.id = ${userId} AND u.couple_id = ${coupleId} AND newest.at IS NOT NULL AND (u.chat_delivered_at IS NULL OR u.chat_delivered_at < newest.at)
      RETURNING u.chat_read_at, u.chat_delivered_at`;
    // Only when it was news, or two open chats would keep each other fetching.
    if (row) this.chat.marks(coupleId, userId, row.chat_read_at, row.chat_delivered_at);
  }

  async hasArrived(userId: string, messageId: string) {
    const [row] = await this.sql`
      SELECT 1 FROM messages m JOIN users u ON u.id = ${userId} AND u.couple_id = m.couple_id
      WHERE m.id = ${messageId} AND (u.chat_delivered_at IS NULL OR u.chat_delivered_at < m.created_at)`;
    // Also true when the message is gone, or they're not together anymore: nothing left to ask.
    return !row;
  }
}
