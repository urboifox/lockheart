import { closestFingers, KISS_APART, touchSchema, type Finger, type Ink, type TouchEvent } from '@lockheart/shared';

/** Close code for a connection replaced by a newer one of the same person: don't come back. */
export const REPLACED = 4000;
/** The app says something at least every 4 seconds; after this long without it, they're gone. */
export const GONE_MS = 12_000;
const HOLD_MS = 250;
/** Lines that don't stay are gone this long after they end. */
const LINE_MS = 5000;
/** Numbers (three per point) remembered of lines that stay: many minutes of drawing. The oldest lines go first. */
const MAX_LINES = 120_000;
/** In screen widths. A bit further to let go than to touch, so it doesn't flicker at the edge. */
const TOUCHING = 0.2;

export type Line = { send: (data: string) => void; close: (code?: number, reason?: string) => void };
type Person = { line: Line; at: Finger | null; draw: boolean; seen: number };
/** A whole line, for whoever comes in later. */
type Drawn = Ink & { by: string; endedAt: number; /** A line we can't read: its pieces. */ locked?: string[] };
type Room = { people: Map<string, Person>; kissed: boolean; keep: boolean; lines: Drawn[]; hold?: ReturnType<typeof setTimeout> };

/**
 * Touch: passes the fingers on to the other phone, and decides when they touch, so both
 * phones kiss at the same moment. A finger can also draw; the other
 * phone then shows lines instead, and it doesn't kiss. Only in memory: this app runs as one process.
 */
export class TouchRooms {
  private rooms = new Map<string, Room>();
  private sweeper?: ReturnType<typeof setInterval>;

  isHere(coupleId: string, userId: string) {
    return !!this.rooms.get(coupleId)?.people.has(userId);
  }

  join(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId) ?? { people: new Map<string, Person>(), kissed: false, keep: false, lines: [] };
    this.rooms.set(coupleId, room);
    room.people.get(userId)?.line.close(REPLACED, 'replaced');
    room.people.set(userId, { line, at: null, draw: false, seen: Date.now() });
    this.judge(room);
    const other = this.other(room, userId);
    this.tell(line, { type: 'partner', here: !!other });
    if (other || room.keep) this.tell(line, { type: 'keep', keep: room.keep });
    if (room.keep) {
      for (const { by, endedAt: _, locked, ...ink } of room.lines) {
        const mine = by === userId;
        if (locked) for (const text of locked) this.tell(line, { type: 'locked', n: ink.n, text, again: true, mine });
        else this.tell(line, { type: 'ink', ink, again: true, mine });
      }
    }
    if (other) {
      this.tell(other.line, { type: 'partner', here: true });
      if (other.draw) this.tell(line, { type: 'mode', draw: true });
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
    const other = this.other(room, userId);
    if (input.data.draw !== undefined && input.data.draw !== me.draw) {
      me.draw = input.data.draw;
      me.at = null;
      if (other) this.tell(other.line, { type: 'mode', draw: me.draw });
      this.judge(room);
    }
    if (input.data.keep !== undefined && input.data.keep !== room.keep) {
      room.keep = input.data.keep;
      if (!room.keep) room.lines = [];
      // Both of them, so two taps at the same moment still end up the same.
      for (const p of room.people.values()) this.tell(p.line, { type: 'keep', keep: room.keep });
    }
    // Passed on as it is: the other phone plays the line back.
    if (input.data.ink) {
      this.remember(room, userId, input.data.ink);
      if (other) this.tell(other.line, { type: 'ink', ink: input.data.ink });
    }
    if (input.data.locked) {
      const { n, end, text } = input.data.locked;
      this.remember(room, userId, { n, a: 1, p: [], end }, text);
      if (other) this.tell(other.line, { type: 'locked', n, text });
    }
    // Without `at` it only says "still here".
    if (input.data.at === undefined) return;
    me.at = input.data.at;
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

  private remember(room: Room, by: string, ink: Ink, locked?: string) {
    const now = Date.now();
    if (!room.keep) room.lines = room.lines.filter((l) => !l.endedAt || now - l.endedAt < LINE_MS);
    let line = room.lines.find((l) => l.by === by && l.n === ink.n);
    if (!line) room.lines.push((line = { n: ink.n, a: ink.a, p: [], end: true, by, endedAt: 0 }));
    line.p.push(...ink.p);
    if (locked) (line.locked ??= []).push(locked);
    if (ink.end) line.endedAt = now;
    // A point is about 8 letters of a locked piece.
    const sizeOf = (l: Drawn) => l.p.length + (l.locked ?? []).reduce((sum, t) => sum + t.length / 3, 0);
    let size = room.lines.reduce((sum, l) => sum + sizeOf(l), 0);
    while (size > MAX_LINES && room.lines.length > 1) size -= sizeOf(room.lines.shift()!);
  }

  private other(room: Room, userId: string) {
    for (const [id, p] of room.people) if (id !== userId) return p;
    return null;
  }

  private judge(room: Room) {
    // A finger that draws doesn't kiss.
    const [a, b] = [...room.people.values()].map((p) => (p.draw ? null : p.at));
    const far = a && b ? closestFingers(a, b).far : Infinity;
    if (far > KISS_APART) {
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
