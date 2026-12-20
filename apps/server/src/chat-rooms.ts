import { chatLineSchema, type ChatEvent, type Message } from '@lockheart/shared';
import type { Sql } from './db';
import { REPLACED, type Line } from './touch';

/** The phone repeats "typing" every few seconds; without that, it stopped (or lost its connection). */
const TYPING_MS = 6000;

type Person = { line: Line; looking: boolean; typing?: ReturnType<typeof setTimeout>; recording?: boolean };

/** Who has the chat open right now: they hear at once that something changed, or that the other one is typing. */
export class ChatRooms {
  private rooms = new Map<string, Map<string, Person>>();

  constructor(private sql: Sql) {}

  join(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId) ?? new Map<string, Person>();
    this.rooms.set(coupleId, room);
    const before = room.get(userId);
    clearTimeout(before?.typing);
    before?.line.close(REPLACED, 'replaced');
    room.set(userId, { line, looking: false });
    const other = this.other(coupleId, userId);
    if (!other) return;
    this.tell(other.line, { type: 'here', here: true, looking: false });
    this.tell(line, { type: 'here', here: true, looking: other.looking });
    if (other.typing) this.tell(line, { type: 'typing', typing: true, ...(other.recording ? { recording: true } : {}) });
  }

  receive(coupleId: string, userId: string, line: Line, raw: string) {
    const me = this.rooms.get(coupleId)?.get(userId);
    if (me?.line !== line) return;
    let input;
    try {
      input = chatLineSchema.safeParse(JSON.parse(raw));
    } catch {
      return;
    }
    if (!input.success) return;
    const { typing, recording, looking, read } = input.data;
    if (typing !== undefined) this.setTyping(coupleId, userId, me, typing, typing && !!recording);
    if (looking !== undefined && looking !== me.looking) {
      me.looking = looking;
      const other = this.other(coupleId, userId);
      if (other) this.tell(other.line, { type: 'here', here: true, looking });
    }
    if (read) void this.read(coupleId, userId).catch((err) => console.error('[chat] read', err));
  }

  leave(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId);
    const me = room?.get(userId);
    if (!room || me?.line !== line) return;
    this.setTyping(coupleId, userId, me, false);
    room.delete(userId);
    const other = this.other(coupleId, userId);
    if (other) this.tell(other.line, { type: 'here', here: false, looking: false });
    if (!room.size) this.rooms.delete(coupleId);
  }

  isOpen(coupleId: string, userId: string) {
    return !!this.rooms.get(coupleId)?.has(userId);
  }

  /** A new message from `userId`, as their partner sees it. They're done typing: the hearts make place for it. */
  sent(coupleId: string, userId: string, message: Message) {
    const me = this.rooms.get(coupleId)?.get(userId);
    if (me) {
      clearTimeout(me.typing);
      me.typing = undefined;
      me.recording = false;
    }
    const other = this.other(coupleId, userId);
    if (other) this.tell(other.line, { type: 'message', message });
  }

  /** `userId` saw everything so far; their partner's checks turn pink at once. */
  async read(coupleId: string, userId: string, at = new Date()) {
    const [row] = await this.sql<{ chat_read_at: Date; chat_delivered_at: Date }[]>`
      UPDATE users SET chat_read_at = GREATEST(chat_read_at, ${at}), chat_delivered_at = GREATEST(chat_delivered_at, ${at}) WHERE id = ${userId} AND couple_id = ${coupleId}
      RETURNING chat_read_at, chat_delivered_at`;
    if (row) this.marks(coupleId, userId, row.chat_read_at, row.chat_delivered_at);
  }

  marks(coupleId: string, userId: string, readAt: Date | null, deliveredAt: Date | null) {
    const other = this.other(coupleId, userId);
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    if (other) this.tell(other.line, { type: 'marks', readAt: iso(readAt), deliveredAt: iso(deliveredAt) });
  }

  /** `userId` did something else in the chat. */
  changed(coupleId: string, userId: string) {
    const other = this.other(coupleId, userId);
    if (other) this.tell(other.line, { type: 'changed' });
  }

  private setTyping(coupleId: string, userId: string, me: Person, typing: boolean, recording = false) {
    const same = !!me.typing === typing && !!me.recording === recording;
    clearTimeout(me.typing);
    me.typing = typing ? setTimeout(() => this.setTyping(coupleId, userId, me, false), TYPING_MS) : undefined;
    me.typing?.unref();
    me.recording = recording;
    const other = this.other(coupleId, userId);
    if (!same && other) this.tell(other.line, { type: 'typing', typing, ...(recording ? { recording } : {}) });
  }

  private other(coupleId: string, userId: string) {
    for (const [id, p] of this.rooms.get(coupleId) ?? []) if (id !== userId) return p;
    return null;
  }

  private tell(line: Line, event: ChatEvent) {
    try {
      line.send(JSON.stringify(event));
    } catch {
      // Closing right now; leave() follows.
    }
  }
}
