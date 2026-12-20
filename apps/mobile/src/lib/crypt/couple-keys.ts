import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import type { HelloHex, KeysCreate, KeysInfo } from '@lockheart/shared';
import type { Aes } from './aes';
import { packed } from './bytes';
import {
  keepsPromise,
  lockKeys,
  newCoupleKey,
  newHello,
  newKeyPair,
  newRecoveryCode,
  openKeys,
  promiseOf,
  recoveryPair,
  safetyCode,
  type CoupleKey,
  type Hello,
  type KeyPair,
} from './keys';
import { seal, unseal } from './seal';

/** What this phone keeps in its secure storage. Everything in hex. */
export type SavedKeys = {
  coupleId: string;
  me: { secret: string; open: string };
  keys: { version: number; key: string }[];
  /** Your partner's phone, once the six digits matched. Nothing else may hand us keys. */
  partner: string | null;
  /** Whose phone that is, and the first key they may have: somebody new doesn't get what came before them. */
  partnerId?: string;
  since?: number;
  recovery: string | null;
  /** This couple is encrypted. Never goes back to false, whatever the server says. */
  sealed?: boolean;
  /** Nothing readable is left from before either, so anything readable is refused. */
  strict?: boolean;
};
export type KeyStore = { load: () => Promise<SavedKeys | null>; save: (keys: SavedKeys) => Promise<void> };
export type KeyServer = {
  info: () => Promise<KeysInfo>;
  phone: (open: string) => Promise<unknown>;
  ask: (promise: string) => Promise<unknown>;
  hello: (hello: HelloHex) => Promise<unknown>;
  create: (keys: KeysCreate) => Promise<unknown>;
};

export class KeyTrouble extends Error {
  why: 'cheating' | 'wrong_code' | 'need_key' | 'not_ready';
  constructor(why: KeyTrouble['why']) {
    super(`keys: ${why}`);
    this.why = why;
  }
}

/** `none`: nobody has one yet. `need_key`: this phone has to get it. `partner_needs_key`: the other phone does. */
export type KeyStatus = 'none' | 'need_key' | 'partner_needs_key' | 'ready';
type Roster = { phones: Record<string, string>; recovery: string | null };

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const toHex = (h: Hello): HelloHex => ({ open: bytesToHex(h.open), random: bytesToHex(h.random) });
const fromHex = (h: HelloHex): Hello => ({ open: hexToBytes(h.open), random: hexToBytes(h.random) });
/** The server files the recovery box under this. It never sees the code's public half, so it can't make such a box itself. */
const recoveryName = (pair: KeyPair) => bytesToHex(sha256(packed('lockheart/1/recovery-name', pair.open)));

/**
 * The couple's key on this phone: getting it, handing it over, making a new one. Nothing the server says is believed
 * unless a key we already trust proves it, or two people compared the digits.
 */
export class CoupleKeys {
  private saved: SavedKeys | null = null;
  private hello: Hello | null = null;
  private other: Hello | null = null;

  constructor(
    private aes: Aes,
    private server: KeyServer,
    private store: KeyStore,
    private coupleId: string,
    private myId: string,
    private partnerId: string,
  ) {}

  /** Newest first. */
  async keys(): Promise<CoupleKey[]> {
    const { keys } = await this.mine();
    return keys.map((k) => ({ version: k.version, key: hexToBytes(k.key) })).sort((a, b) => b.version - a.version);
  }

  async flags() {
    const { sealed, strict } = await this.mine();
    return { sealed: !!sealed, strict: !!strict };
  }

  async mark(flags: { sealed?: true; strict?: true }) {
    const mine = await this.mine();
    if ((flags.sealed && !mine.sealed) || (flags.strict && !mine.strict)) await this.keep({ ...mine, ...flags });
  }

  async recoveryCode() {
    return (await this.mine()).recovery;
  }

  /** Looks at what the server has, and takes a newer key if it really comes from one of our two phones. */
  async sync(): Promise<KeyStatus> {
    const mine = await this.mine();
    const info = await this.server.info();
    if (info.mine !== mine.me.open) await this.server.phone(mine.me.open);
    const newest = Math.max(0, ...mine.keys.map((k) => k.version));
    // Older than what we have: somebody turned the clock back.
    if (info.version < newest) throw new KeyTrouble('cheating');
    if (info.version === 0) return 'none';
    if (info.version > newest && !(await this.take(info))) return 'need_key';
    const { partner } = await this.mine();
    return partner && info.boxes.some((b) => b.to === partner) && (!info.partner || info.partner === partner)
      ? 'ready'
      : 'partner_needs_key';
  }

  // ---------- Comparing the six digits ----------

  /** This phone needs the key. */
  async ask() {
    await this.sync();
    this.other = null;
    this.hello = newHello(this.aes, this.pair(await this.mine()));
    await this.server.ask(bytesToHex(promiseOf(this.hello, this.coupleId)));
  }

  /** Call it until there's a code. Both phones do; the one that didn't ask answers with its half. */
  async code(): Promise<string | null> {
    const { handover } = await this.server.info();
    if (!handover) return null;
    if (handover.mine) {
      if (!this.hello || !handover.answer || bytesToHex(promiseOf(this.hello, this.coupleId)) !== handover.promise) return null;
      if (!handover.shown) await this.server.hello(toHex(this.hello));
      this.other = fromHex(handover.answer);
      return safetyCode(this.hello, this.other, this.coupleId);
    }
    if (!handover.answer) {
      this.other = null;
      this.hello = newHello(this.aes, this.pair(await this.mine()));
      await this.server.hello(toHex(this.hello));
      return null;
    }
    if (!handover.shown || !this.hello) return null;
    const shown = fromHex(handover.shown);
    if (!keepsPromise(hexToBytes(handover.promise), shown, this.coupleId)) throw new KeyTrouble('cheating');
    this.other = shown;
    return safetyCode(shown, this.hello, this.coupleId);
  }

  /** The digits match, says the person with the key (or the first of the two). Always a new key: the old phone may be in other hands. */
  async handOver() {
    const other = this.other;
    if (!other) throw new KeyTrouble('not_ready');
    const mine = await this.mine();
    const info = await this.server.info();
    if (info.version !== Math.max(0, ...mine.keys.map((k) => k.version))) throw new KeyTrouble('need_key');
    // There's a recovery code from the start: without one, losing both phones loses everything.
    await this.create(info.version, { ...mine, partner: bytesToHex(other.open), recovery: mine.recovery ?? newRecoveryCode(this.aes) });
    this.hello = this.other = null;
  }

  /** The digits match, says the person who asked. The key may still be on its way: `need_key` until it's there. */
  async accept(): Promise<KeyStatus> {
    if (!this.other) throw new KeyTrouble('not_ready');
    await this.keep({ ...(await this.mine()), partner: bytesToHex(this.other.open) });
    return this.sync();
  }

  // ---------- The recovery code ----------

  /** A new code; the old one stops working. */
  async newRecovery(): Promise<string> {
    const mine = await this.mine();
    const info = await this.server.info();
    if (!mine.keys.length || info.version !== Math.max(...mine.keys.map((k) => k.version))) throw new KeyTrouble('need_key');
    const recovery = newRecoveryCode(this.aes);
    await this.create(info.version, { ...mine, recovery });
    return recovery;
  }

  async recover(typed: string) {
    const mine = await this.mine();
    const info = await this.server.info();
    let pair: KeyPair;
    try {
      pair = recoveryPair(typed, this.coupleId);
    } catch {
      throw new KeyTrouble('wrong_code');
    }
    const box = info.boxes.find((b) => b.to === recoveryName(pair));
    if (!box) throw new KeyTrouble('wrong_code');
    const keys = await this.open(box.box, pair, box.from);
    const roster = await this.roster(info, keys);
    await this.create(info.version, {
      ...mine,
      keys: keys.map((k) => ({ version: k.version, key: bytesToHex(k.key) })),
      partner: roster.phones[this.partnerId] ?? null,
      recovery: roster.recovery,
    });
  }

  /** Both phones and the code are gone. What's there stays locked for good; this is the first key of a new start. */
  async startOver() {
    const info = await this.server.info();
    await this.create(info.version, { ...(await this.mine()), keys: [], partner: null, recovery: null });
  }

  // ---------- Inside ----------

  private async mine(): Promise<SavedKeys> {
    this.saved ??= await this.store.load();
    if (this.saved?.coupleId !== this.coupleId) {
      const pair = newKeyPair(this.aes);
      await this.keep({
        coupleId: this.coupleId,
        me: { secret: bytesToHex(pair.secret), open: bytesToHex(pair.open) },
        keys: [],
        partner: null,
        partnerId: this.partnerId,
        recovery: null,
      });
    } else if (this.saved.partnerId !== this.partnerId) {
      const someoneNew = !!this.saved.partnerId;
      await this.keep({
        ...this.saved,
        partnerId: this.partnerId,
        ...(someoneNew ? { partner: null, recovery: null, since: Math.max(0, ...this.saved.keys.map((k) => k.version)) + 1 } : {}),
      });
    }
    return this.saved!;
  }

  private async keep(next: SavedKeys) {
    await this.store.save(next);
    this.saved = next;
  }

  private pair = (s: SavedKeys): KeyPair => ({ secret: hexToBytes(s.me.secret), open: hexToBytes(s.me.open) });
  private about = (kind: string, version: number) => ({ coupleId: this.coupleId, kind, id: String(version), by: '' });

  private async open(box: string, me: KeyPair, from: string): Promise<CoupleKey[]> {
    try {
      return await openKeys(this.aes, hexToBytes(box), me, hexToBytes(from), this.coupleId);
    } catch {
      throw new KeyTrouble('cheating');
    }
  }

  private async roster(info: KeysInfo, keys: CoupleKey[]): Promise<Roster> {
    const newest = keys.find((k) => k.version === info.version);
    if (!newest || !info.roster) throw new KeyTrouble('cheating');
    try {
      return JSON.parse(utf8(await unseal(this.aes, [newest], hexToBytes(info.roster), this.about('roster', info.version)))) as Roster;
    } catch {
      throw new KeyTrouble('cheating');
    }
  }

  /** Takes the newest keys, or says no when this phone can't know whether they're real. */
  private async take(info: KeysInfo): Promise<boolean> {
    const mine = await this.mine();
    const box = info.boxes.find((b) => b.to === mine.me.open);
    if (!box) return false;
    if (box.from !== mine.me.open && box.from !== mine.partner) {
      // Your partner's new phone, let in with the recovery code: only someone with our last key can say so.
      const known = mine.keys.map((k) => ({ version: k.version, key: hexToBytes(k.key) }));
      if (!info.intro || !known.length) return false;
      try {
        if (utf8(await unseal(this.aes, known, hexToBytes(info.intro), this.about('intro', info.version))) !== box.from) return false;
      } catch {
        return false;
      }
    }
    const keys = await this.open(box.box, this.pair(mine), box.from);
    const { phones, recovery } = await this.roster(info, keys);
    // Nobody swaps a key we already use.
    const oldest = Math.min(...keys.map((k) => k.version));
    const kept = mine.keys.every((k) => k.version < oldest || keys.some((n) => n.version === k.version && same(n.key, hexToBytes(k.key))));
    // From before your partner's time: theirs to not have, ours to keep.
    const before = mine.keys.filter((k) => k.version < oldest);
    if (!kept || phones[this.myId] !== mine.me.open) throw new KeyTrouble('cheating');
    await this.keep({
      ...mine,
      keys: [...before, ...keys.map((k) => ({ version: k.version, key: bytesToHex(k.key) }))],
      partner: phones[this.partnerId] ?? null,
      recovery,
    });
    return true;
  }

  /** Makes the next key and locks all of them for both phones and the recovery code. Saved here once the server has it. */
  private async create(base: number, next: SavedKeys) {
    const me = this.pair(next);
    const version = base + 1;
    const old = next.keys.map((k) => ({ version: k.version, key: hexToBytes(k.key) }));
    const fresh = newCoupleKey(this.aes, version);
    const keys = [...old, fresh];
    const last = old.reduce<CoupleKey | null>((a, k) => (!a || k.version > a.version ? k : a), null);
    const lock = async (to: Uint8Array, name = bytesToHex(to), which = keys) => ({
      to: name,
      from: next.me.open,
      box: bytesToHex(await lockKeys(this.aes, which, me, to, this.coupleId)),
    });
    const recovery = next.recovery ? recoveryPair(next.recovery, this.coupleId) : null;
    const roster: Roster = {
      phones: { [this.myId]: next.me.open, ...(next.partner ? { [this.partnerId]: next.partner } : {}) },
      recovery: next.recovery,
    };
    if ((await this.server.info()).mine !== next.me.open) await this.server.phone(next.me.open);
    // One for ourselves too: if the app closes before it's saved here, the next sync picks it up.
    await this.server.create({
      base,
      boxes: [
        await lock(me.open),
        ...(next.partner
          ? [
              await lock(
                hexToBytes(next.partner),
                next.partner,
                keys.filter((k) => k.version >= (next.since ?? 0)),
              ),
            ]
          : []),
        ...(recovery ? [await lock(recovery.open, recoveryName(recovery))] : []),
      ],
      roster: bytesToHex(await seal(this.aes, fresh, utf8ToBytes(JSON.stringify(roster)), this.about('roster', version))),
      intro: last && bytesToHex(await seal(this.aes, last, utf8ToBytes(next.me.open), this.about('intro', version))),
    });
    await this.keep({ ...next, keys: [...next.keys, { version, key: bytesToHex(fresh.key) }] });
  }
}

const utf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
