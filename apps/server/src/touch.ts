import { KISS_ASPECT, touchSchema, type TouchEvent } from '@lockheart/shared';

/** Close code for a connection replaced by a newer one of the same person: don't come back. */
export const REPLACED = 4000;
/** The app says something at least every 4 seconds; after this long without it, they're gone. */
const GONE_MS = 12_000;
const HOLD_MS = 250;
/** In screen widths. A bit further to let go than to touch, so it doesn't flicker at the edge. */
const TOUCHING = 0.2;
const APART = 0.3;

export type Line = { send: (data: string) => void; close: (code?: number, reason?: string) => void };
type Person = { line: Line; at: { x: number; y: number } | null; seen: number };
type Room = { people: Map<string, Person>; kissed: boolean; hold?: ReturnType<typeof setTimeout> };

/**
 * Thumb kiss: passes each finger on to the other phone, and decides when they touch, so both
 * phones kiss at the same moment. Only in memory: this app runs as one process.
 */
export class TouchRooms {
  private rooms = new Map<string, Room>();
  private sweeper?: ReturnType<typeof setInterval>;

  isHere(coupleId: string, userId: string) {
    return !!this.rooms.get(coupleId)?.people.has(userId);
  }

  join(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId) ?? { people: new Map<string, Person>(), kissed: false };
    this.rooms.set(coupleId, room);
    room.people.get(userId)?.line.close(REPLACED, 'replaced');
    room.people.set(userId, { line, at: null, seen: Date.now() });
    this.judge(room);
    const other = this.other(room, userId);
    this.tell(line, { type: 'partner', here: !!other });
    if (other) {
      this.tell(other.line, { type: 'partner', here: true });
      if (other.at) this.tell(line, { type: 'touch', at: other.at });
    }
    if (!this.sweeper) {
      this.sweeper = setInterval(() => this.sweep(), 5000);
      this.sweeper.unref();
    }
  }

  receive(coupleId: string, userId: string, line: Line, raw: string) {
    const room = this.rooms.get(coupleId);
    const me = room?.people.get(userId);
    if (!room || me?.line !== line) return;
    let input;
    try {
      input = touchSchema.safeParse(JSON.parse(raw));
    } catch {
      return;
    }
    if (!input.success) return;
    me.seen = Date.now();
    // Without `at` it only says "still here".
    if (input.data.at === undefined) return;
    me.at = input.data.at;
    const other = this.other(room, userId);
    if (other) this.tell(other.line, { type: 'touch', at: me.at });
    this.judge(room);
  }

  leave(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId);
    if (!room || room.people.get(userId)?.line !== line) return;
    room.people.delete(userId);
    this.judge(room);
    for (const p of room.people.values()) this.tell(p.line, { type: 'partner', here: false });
    if (!room.people.size) this.rooms.delete(coupleId);
    if (!this.rooms.size) {
      clearInterval(this.sweeper);
      this.sweeper = undefined;
    }
  }

  private other(room: Room, userId: string) {
    for (const [id, p] of room.people) if (id !== userId) return p;
    return null;
  }

  private judge(room: Room) {
    const [a, b] = [...room.people.values()].map((p) => p.at);
    const far = a && b ? Math.hypot(a.x - b.x, (a.y - b.y) * KISS_ASPECT) : Infinity;
    if (far > APART) {
      clearTimeout(room.hold);
      room.hold = undefined;
      room.kissed = false;
    } else if (far < TOUCHING && !room.kissed && !room.hold) {
      room.hold = setTimeout(() => {
        room.hold = undefined;
        room.kissed = true;
        for (const p of room.people.values()) this.tell(p.line, { type: 'kiss' });
      }, HOLD_MS);
    }
  }

  private tell(line: Line, event: TouchEvent) {
    try {
      line.send(JSON.stringify(event));
    } catch {
      // Closing right now; leave() follows.
    }
  }

  private sweep() {
    for (const [coupleId, room] of this.rooms) {
      for (const [userId, p] of room.people) {
        if (Date.now() - p.seen < GONE_MS) continue;
        p.line.close(1001, 'gone');
        this.leave(coupleId, userId, p.line);
      }
    }
  }
}
