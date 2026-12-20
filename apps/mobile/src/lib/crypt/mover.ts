import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { SEALED, type MomentSecret, type MoveItem, type MoveKind, type MoveNext, type MoveOriginals } from '@lockheart/shared';
import type { Item } from './vault';

/** What moving needs from the phone, so the tests can do it with the real server too. */
export type MoveTools = {
  myId: string;
  lock: (item: Item, data: Uint8Array) => Promise<Uint8Array>;
  open: (item: Item, data: Uint8Array) => Promise<Uint8Array>;
  /** The small version of a picture. */
  small: (picture: Uint8Array, of: 'messages' | 'drawings' | 'moments') => Uint8Array | Promise<Uint8Array>;
  base64: (data: Uint8Array) => string;
  fromBase64: (text: string) => Uint8Array;
  download: (path: string) => Promise<Uint8Array>;
  next: () => Promise<MoveNext>;
  send: (kind: MoveKind, item: string, fields: Record<string, string>, file: Uint8Array | null) => Promise<unknown>;
  sendText: (kind: MoveKind, item: string, text: string) => Promise<unknown>;
  originals: () => Promise<MoveOriginals>;
  checked: (kind: MoveKind, item: string, same: boolean) => Promise<unknown>;
};

export class MoveTrouble extends Error {}

const PATH = { message: 'messages', drawing: 'drawings', moment: 'moments' } as const;
const FILE = { message: 'photo', drawing: 'drawing', moment: 'card' } as const;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && bytesToHex(a) === bytesToHex(b);
const isPicture = (kind: MoveKind): kind is keyof typeof PATH => kind in PATH;

export function mover(t: MoveTools) {
  const lockText = async (item: Item, text: string) => SEALED + t.base64(await t.lock(item, utf8ToBytes(text)));
  const openText = async (item: Item, text: unknown) => {
    if (typeof text !== 'string' || !text.startsWith(SEALED)) throw new MoveTrouble('not locked');
    return new TextDecoder().decode(await t.open(item, t.fromBase64(text.slice(SEALED.length))));
  };
  /** Whose it is, for the lock. A list entry or a card is nobody's own. */
  const mineOf = (kind: MoveKind, by: unknown) => (kind === 'message' || kind === 'drawing' || kind === 'answer' ? by === t.myId : null);
  const textItem = (kind: MoveKind, item: string, by: unknown): Item => ({
    kind: kind === 'message' ? 'text' : kind,
    id: kind === 'answer' ? item.split('/')[0]! : item,
    mine: mineOf(kind, by),
  });
  const fileItem = (kind: keyof typeof FILE, item: string, mine: boolean | null, voice: boolean): Item => ({
    kind: voice ? 'voice' : FILE[kind],
    id: item,
    mine,
  });

  async function move(m: MoveItem) {
    const { kind, item } = m;
    if (!isPicture(kind)) return t.sendText(kind, item, await lockText(textItem(kind, item, m.by), m.text!));
    const mine = mineOf(kind, m.by);
    const fields: Record<string, string> = {};
    if (kind === 'moment') {
      const secret: MomentSecret = { title: m.text!, date: m.date!, color: m.color ?? null };
      fields.text = await lockText(textItem(kind, item, null), JSON.stringify(secret));
    } else if (m.voice) fields.text = await lockText({ kind: 'wave', id: item, mine }, JSON.stringify(m.wave ?? []));
    else if (m.text != null) fields.text = await lockText(textItem(kind, item, m.by), m.text);
    if (m.reactions?.length) {
      const reactions = m.reactions.map(async (r) => ({
        by: r.by,
        reaction: await lockText({ kind: 'reaction', id: item, mine: r.by === t.myId }, r.reaction),
      }));
      fields.reactions = JSON.stringify(await Promise.all(reactions));
    }
    let file: Uint8Array | null = null;
    if (m.file) {
      // Exactly the file that was there, nothing is made smaller or drawn again.
      const old = await t.download(m.voice ? `/messages/${item}/voice` : `/${PATH[kind]}/${item}/image`);
      file = await t.lock(fileItem(kind, item, mine, !!m.voice), old);
      if (!m.voice) {
        const which = fileItem(kind, item, mine, false);
        const thumb = await t.lock({ ...which, kind: `${which.kind}-small` }, await t.small(old, PATH[kind]));
        const both = new Uint8Array(thumb.length + file.length);
        both.set(thumb);
        both.set(file, thumb.length);
        file = both;
        Object.assign(fields, { width: String(m.width), height: String(m.height), thumb: String(thumb.length) });
      }
    }
    await t.send(kind, item, fields, file);
  }

  /** Whether the locked one opens to exactly what was there. */
  async function matches({ kind, item, was, now }: MoveOriginals['items'][number]): Promise<boolean> {
    // Deleted since: nothing to compare.
    if (!now || now.deleted_at) return true;
    const by = was.sender_user_id ?? was.user_id;
    if (kind === 'todo') return (await openText(textItem(kind, item, by), now.title)) === was.title;
    if (kind === 'answer') return (await openText(textItem(kind, item, by), now.body)) === was.body;
    if (kind === 'countdown')
      return now.countdown_label == null || (await openText(textItem(kind, item, by), now.countdown_label)) === was.countdown_label;
    const mine = mineOf(kind, by);
    const voice = was.voice_ms != null;
    if (kind === 'moment') {
      const secret = JSON.parse(await openText(textItem(kind, item, null), now.title)) as MomentSecret;
      if (secret.title !== was.title || secret.date !== was.date || secret.color !== (was.color ?? null)) return false;
    } else if (voice) {
      if ((await openText({ kind: 'wave', id: item, mine }, now.body)) !== JSON.stringify(was.voice_wave ?? [])) return false;
    } else if (was.body != null && (await openText(textItem(kind, item, by), now.body)) !== was.body) return false;
    for (const r of (now.reactions as { user_id: string; reaction: string }[] | null) ?? [])
      await openText({ kind: 'reaction', id: item, mine: r.user_id === t.myId }, r.reaction);
    if (!was.storage_key) return true;
    // Another address than the old file had, so it can't come from a cache.
    const path = voice ? `/messages/${item}/voice?moved=1` : `/${PATH[kind]}/${item}/image?moved=1`;
    const opened = await t.open(fileItem(kind, item, mine, voice), await t.download(path));
    return same(opened, await t.download(`/move/file/${kind}/${item}`));
  }

  return {
    /** Locks whatever is left. Stops and continues wherever it was. */
    async moveAll(tell: (left: number) => void, stop: () => boolean) {
      let before = Infinity;
      for (;;) {
        const { items, left } = await t.next();
        tell(left);
        if (!items.length || stop()) return left;
        // The same ones come back: something refuses to move, and trying forever doesn't help.
        if (left >= before) throw new MoveTrouble('Some things couldn’t be locked. They’re still there as they were.');
        before = left;
        let still = left;
        for (const item of items) {
          if (stop()) return still;
          await move(item);
          tell(--still);
        }
      }
    },
    /** Compares what the other phone moved with the originals. Anything that's off gets its original back. */
    async checkAll(tell: (left: number) => void, stop: () => boolean) {
      let wrong = 0;
      for (;;) {
        const { items, left, leftForPartner } = await t.originals();
        tell(left);
        if (!items.length || stop()) return { left, leftForPartner, wrong };
        let still = left;
        for (const one of items) {
          if (stop()) return { left: still, leftForPartner, wrong };
          // Only what really opened wrongly counts: a lost connection throws before this.
          const ok = await matches(one).catch((err: unknown) => {
            if (
              err instanceof Error &&
              (err.name === 'CannotOpen' || err instanceof MoveTrouble || err instanceof SyntaxError || /^cannot open/.test(err.message))
            )
              return false;
            throw err;
          });
          if (!ok) wrong++;
          await t.checked(one.kind, one.item, ok);
          tell(--still);
        }
      }
    },
  };
}
