import { JAR_SHAKE_MS, jarReadySchema, type JarEvent, type OpenedJar } from '@lockheart/shared';
import { GONE_MS, REPLACED, type Line } from './touch';

type Person = { line: Line; ready: boolean; seen: number };
type Room = { people: Map<string, Person>; shake?: ReturnType<typeof setTimeout> };

/**
 * Who is looking at their full love jar right now. While both hold it, it shakes, and then pops on
 * both phones at the same moment. Only in memory, like Touch.
 */
export class JarRooms {
  private rooms = new Map<string, Room>();
  private sweeper?: ReturnType<typeof setInterval>;

  /** `open` empties the jar and picks the memory; null if it wasn't full after all. */
  constructor(private open: (coupleId: string) => Promise<OpenedJar | null>) {}

  isHere(coupleId: string, userId: string) {
    return !!this.rooms.get(coupleId)?.people.has(userId);
  }

  join(coupleId: string, userId: string, line: Line) {
    const room: Room = this.rooms.get(coupleId) ?? { people: new Map() };
    this.rooms.set(coupleId, room);
    room.people.get(userId)?.line.close(REPLACED, 'replaced');
    room.people.set(userId, { line, ready: false, seen: Date.now() });
    this.judge(coupleId, room);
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
      input = jarReadySchema.safeParse(JSON.parse(raw));
    } catch {
      return;
    }
    if (!input.success) return;
    me.seen = Date.now();
    // Without `ready` it only says "still here".
    if (input.data.ready === undefined || input.data.ready === me.ready) return;
    me.ready = input.data.ready;
    this.judge(coupleId, room);
  }

  leave(coupleId: string, userId: string, line: Line) {
    const room = this.rooms.get(coupleId);
    if (!room || room.people.get(userId)?.line !== line) return;
    room.people.delete(userId);
    this.judge(coupleId, room);
    if (!room.people.size) this.rooms.delete(coupleId);
    if (!this.rooms.size) {
      clearInterval(this.sweeper);
      this.sweeper = undefined;
    }
  }

  /** Both holding: it shakes. One of you lets go or leaves before it pops: it calms down again. */
  private judge(coupleId: string, room: Room) {
    const both = room.people.size === 2 && [...room.people.values()].every((p) => p.ready);
    if (both && !room.shake) room.shake = setTimeout(() => void this.pop(coupleId, room), JAR_SHAKE_MS);
    else if (!both) {
      clearTimeout(room.shake);
      room.shake = undefined;
    }
    this.tellAll(room);
  }

  private async pop(coupleId: string, room: Room) {
    const opened = await this.open(coupleId).catch((err) => {
      console.error('[jar] open failed', err);
      return null;
    });
    room.shake = undefined;
    for (const p of room.people.values()) {
      p.ready = false;
      if (opened) this.tell(p.line, { type: 'pop', ...opened });
    }
    this.tellAll(room);
  }

  private tellAll(room: Room) {
    for (const [id, me] of room.people) {
      const other = [...room.people].find(([o]) => o !== id)?.[1];
      this.tell(me.line, { type: 'state', here: !!other, ready: !!other?.ready, shaking: !!room.shake });
    }
  }

  private tell(line: Line, event: JarEvent) {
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
