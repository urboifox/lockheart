import { chatLineSchema, type ChatEvent, type Message } from '@lockheart/shared';
import { REPLACED, type Line } from './touch';

/** The phone repeats "typing" every few seconds; without that, it stopped (or lost its connection). */
const TYPING_MS = 6000;

type Person = { line: Line; typing?: ReturnType<typeof setTimeout> };

/** Who has the chat open right now: they hear at once that something changed, or that the other one is typing. */
export class ChatRooms {
  private rooms = new Map<string, Map<string, Person>>();

  join(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId) ?? new Map<string, Person>();
    this.rooms.set(coupleId, room);
    const before = room.get(userId);
    clearTimeout(before?.typing);
    before?.line.close(REPLACED, 'replaced');
    room.set(userId, { line });
    const other = this.other(coupleId, userId);
    if (other?.typing) this.tell(line, { type: 'typing', typing: true });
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
    if (input.success && input.data.typing !== undefined) this.setTyping(coupleId, userId, me, input.data.typing);
  }

  leave(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId);
    const me = room?.get(userId);
    if (!room || me?.line !== line) return;
    this.setTyping(coupleId, userId, me, false);
    room.delete(userId);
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
    }
    const other = this.other(coupleId, userId);
    if (other) this.tell(other.line, { type: 'message', message });
  }

  /** `userId` did something else in the chat. */
  changed(coupleId: string, userId: string) {
    const other = this.other(coupleId, userId);
    if (other) this.tell(other.line, { type: 'changed' });
  }

  private setTyping(coupleId: string, userId: string, me: Person, typing: boolean) {
    const was = !!me.typing;
    clearTimeout(me.typing);
    me.typing = typing ? setTimeout(() => this.setTyping(coupleId, userId, me, false), TYPING_MS) : undefined;
    me.typing?.unref();
    const other = this.other(coupleId, userId);
    if (was !== typing && other) this.tell(other.line, { type: 'typing', typing });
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
