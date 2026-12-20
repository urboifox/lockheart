import { isSealed, SEALED } from '@lockheart/shared';
import { readJson, setJson } from '../kv';
import { phoneAes } from './aes-phone';
import { CoupleKeys, type KeyServer, type SavedKeys } from './couple-keys';
import type { CoupleKey } from './keys';
import { CannotOpen, seal, unseal } from './seal';

/** Who this phone belongs to. Kept, so a drawing can be opened with the app closed. */
export type Pair = { coupleId: string; myId: string; partnerId: string };
type Vault = Pair & { couple: CoupleKeys; keys: CoupleKey[]; sealed: boolean; strict: boolean };

const PAIR = 'pair';
const KEYS = 'keys';

/** Filled in by api.ts, which needs this file itself. */
let server: KeyServer | null = null;
export const setKeyServer = (s: KeyServer) => {
  server = s;
};

let vault: Promise<Vault | null> | null = null;
/** Texts opened before, by what they were locked as: the chat asks for the same ones every few seconds. */
const opened = new Map<string, string>();
const REMEMBER = 3000;

async function load(): Promise<Vault | null> {
  const pair = await readJson<Pair>(PAIR);
  if (!pair || !server) return null;
  const store = { load: () => readJson<SavedKeys>(KEYS), save: (keys: SavedKeys) => setJson(KEYS, keys) };
  const couple = new CoupleKeys(phoneAes, server, store, pair.coupleId, pair.myId, pair.partnerId);
  return { ...pair, couple, keys: await couple.keys(), ...(await couple.flags()) };
}
const get = () =>
  (vault ??= load().catch((err) => {
    // Secure storage can fail for a moment. The next one asks again, and nothing goes out unlocked meanwhile.
    vault = null;
    throw err;
  }));

/** The two of you, as soon as the server says who that is. */
export async function setPair(pair: Pair) {
  const now = await get();
  if (now && now.coupleId === pair.coupleId && now.myId === pair.myId && now.partnerId === pair.partnerId) return;
  await setJson(PAIR, pair);
  vault = null;
  opened.clear();
}

/** Signing out, or leaving each other: the key leaves this phone. */
export async function emptyVault() {
  vault = null;
  opened.clear();
  await setJson(PAIR, null);
  await setJson(KEYS, null);
}

/** Signing in. A key this phone can't read anymore would block it for good; without it, it asks for the key again. */
export async function dropBrokenVault() {
  try {
    await readJson(PAIR);
    await readJson(KEYS);
  } catch {
    await emptyVault();
  }
}

/** The keys themselves changed. */
export async function reloadVault() {
  const v = await get();
  if (v) Object.assign(v, { keys: await v.couple.keys(), ...(await v.couple.flags()) });
}

export const coupleKeys = async () => (await get())?.couple ?? null;
export const isEncrypted = async () => !!(await get())?.sealed;

export const base64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** What it is and which one. `mine`: who it has to be from; left out, either of you, or the two of you together. */
export type Item = { kind: string; id: string; mine?: boolean | null };
/** A thing you both change, like the list: nobody's own. */
export const OURS = null;

const by = (v: Vault, mine: boolean | null) => (mine === null ? '' : mine ? v.myId : v.partnerId);

export async function lockBytes(item: Item, data: Uint8Array): Promise<Uint8Array> {
  const v = await get();
  const key = v?.keys[0];
  if (!v || !key) throw new Error('This phone doesn’t have your key yet.');
  return seal(phoneAes, key, data, { coupleId: v.coupleId, kind: item.kind, id: item.id, by: by(v, item.mine ?? null) });
}

export async function openBytes(item: Item, sealed: Uint8Array): Promise<Uint8Array> {
  const v = await get();
  if (!v) throw new CannotOpen('unknown_key');
  const about = { coupleId: v.coupleId, kind: item.kind, id: item.id };
  if (item.mine !== undefined) return unseal(phoneAes, v.keys, sealed, { ...about, by: by(v, item.mine) });
  try {
    return await unseal(phoneAes, v.keys, sealed, { ...about, by: v.partnerId });
  } catch {
    return unseal(phoneAes, v.keys, sealed, { ...about, by: v.myId });
  }
}

/** Locks a text if the two of you are encrypted, and otherwise leaves it as it is. */
export async function lockText(item: Item, text: string): Promise<string> {
  if (!(await isEncrypted())) return text;
  return SEALED + base64(await lockBytes(item, new TextEncoder().encode(text)));
}

export const UNREADABLE = 'This can’t be opened on this phone';

export async function openText(item: Item, text: string): Promise<string> {
  const v = await get();
  // Once everything of yours is locked, something readable can only have been put there by somebody else.
  if (!isSealed(text)) return v?.strict ? UNREADABLE : text;
  const name = `${item.kind}/${item.id}/${item.mine}/${text}`;
  const before = opened.get(name);
  if (before !== undefined) return before;
  try {
    const plain = new TextDecoder().decode(await openBytes(item, fromBase64(text.slice(SEALED.length))));
    if (opened.size >= REMEMBER) opened.delete(opened.keys().next().value!);
    opened.set(name, plain);
    return plain;
  } catch (err) {
    console.warn('[crypt]', item.kind, err instanceof CannotOpen ? err.why : 'failed');
    return UNREADABLE;
  }
}

/** The file as it came, opened when it's a locked one. */
export async function openFileBytes(item: Item, data: Uint8Array): Promise<Uint8Array> {
  if (data[0] === 1) return openBytes(item, data);
  if ((await get())?.strict) throw new CannotOpen('format');
  return data;
}
