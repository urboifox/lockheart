import type { Me } from '@lockheart/shared';
import { useSyncExternalStore } from 'react';
import { api, keyServer, request, setSealedHandler, upload } from './api';
import { KeyTrouble, type KeyStatus } from './crypt/couple-keys';
import { mover } from './crypt/mover';
import { base64, coupleKeys, fromBase64, lockBytes, openBytes, reloadVault, setPair } from './crypt/vault';
import { getString, setString } from './kv';
import { clearPictures, download, smallOf } from './pictures';
import { File, Paths } from 'expo-file-system';
import { uuid } from './uuid';

/**
 * Where the two of you are with the key.
 * `off`: your partner's app is too old for it. `cheating`: what the server says can't be true.
 */
export type KeysNow = {
  status: KeyStatus | 'off' | 'cheating' | 'unknown';
  sealed: boolean;
  partner: string | null;
  /** Something from before can still be read on the server. */
  readable: boolean;
  /** When nobody has a key yet, one of you has to ask. */
  iAsk: boolean;
  recovery: string | null;
  /** You said you wrote this code down. */
  saved: boolean;
  /** Moving the old chat: how much is left, and what your partner's phone still has to compare. */
  move: { doing: 'locking' | 'checking' | null; left: number; forPartner: number; error: boolean } | null;
};

const NOTHING: KeysNow = {
  status: 'unknown',
  sealed: false,
  partner: null,
  readable: false,
  iAsk: false,
  recovery: null,
  saved: true,
  move: null,
};
let now = NOTHING;
const listeners = new Set<() => void>();
const set = (patch: Partial<KeysNow>) => {
  now = { ...now, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useKeys = () => useSyncExternalStore(subscribe, () => now);

const SAVED = 'recoverySaved';
/** Enough of the code to know it's still that one. */
const nameOf = (code: string) => code.slice(0, 4);

let running: Promise<void> | null = null;
let me: Me | null = null;

async function look() {
  if (!me?.paired) return;
  const { partner, id } = await api.couple();
  if (!partner) return;
  set({ partner: partner.displayName ?? partner.username });
  await setPair({ coupleId: id, myId: me.id, partnerId: partner.id });
  const keys = (await coupleKeys())!;
  try {
    const status = await keys.sync();
    let info = await keyServer.info();
    // Both of you compared the digits, so both phones have it: from now on everything is locked.
    if (status === 'ready' && !info.sealed) {
      await keyServer.seal().then(
        () => (info = { ...info, sealed: true }),
        () => {},
      );
    }
    if (info.sealed) await keys.mark({ sealed: true });
    const recovery = await keys.recoveryCode();
    const { sealed } = await keys.flags();
    set({
      status: status === 'none' && !info.partner ? 'off' : status,
      sealed,
      readable: info.readable,
      iAsk: status === 'need_key' || (status === 'none' && me.id < partner.id),
      recovery,
      saved: !recovery || (await getString(SAVED)) === nameOf(recovery),
    });
  } catch (err) {
    if (!(err instanceof KeyTrouble)) throw err;
    set({ status: 'cheating' });
  } finally {
    await reloadVault();
  }
}

/** Asks the server where we are. Several askers share one answer. */
export function refreshKeys(who: Me | null = me): Promise<void> {
  if (who?.id !== me?.id || !who?.paired) now = NOTHING;
  me = who;
  running ??= look()
    .then(async () => {
      // What your partner's phone locked is compared by itself, quietly, until there's nothing left to compare.
      if (now.status === 'ready' && now.sealed && !(await (await coupleKeys())!.flags()).strict)
        void moveOldChat({ lock: false, stop: () => false });
    })
    .catch((err) => console.warn('[keys]', err))
    .finally(() => {
      running = null;
    });
  return running;
}
setSealedHandler(() => void refreshKeys());
export const forgetKeys = () => {
  me = null;
  set(NOTHING);
};

export async function recoverySaved(code: string) {
  await setString(SAVED, nameOf(code));
  set({ saved: true });
}

// ---------- The old chat ----------

const move = () =>
  mover({
    myId: me!.id,
    lock: lockBytes,
    open: openBytes,
    small: smallOf,
    base64,
    fromBase64,
    download,
    next: () => request('/move/next'),
    async send(kind, item, fields, file) {
      const path = `/move/${kind}/${item}`;
      if (!file) return request(path, { method: 'POST', form: fields });
      const part = new File(Paths.cache, `${uuid()}.sealed`);
      try {
        part.create({ overwrite: true });
        await part.write(file);
        return await upload(path, part, 'application/octet-stream', fields);
      } finally {
        if (part.exists) part.delete();
      }
    },
    sendText: (kind, item, text) => request('/move/text', { method: 'PUT', json: { kind, item, text } }),
    originals: () => request('/move/originals'),
    checked: (kind, item, same) => request('/move/checked', { method: 'PUT', json: { kind, item, same } }),
  });

let moving = false;
/**
 * Locks what's still readable (`lock`), and compares what your partner's phone locked. It can stop at any time and goes
 * on from there. The originals stay on the server.
 */
export async function moveOldChat({ lock, stop }: { lock: boolean; stop: () => boolean }) {
  if (moving || !me || now.status !== 'ready' || !now.sealed) return;
  moving = true;
  const tell = (doing: 'locking' | 'checking') => (left: number) =>
    set({ move: { doing, left, forPartner: now.move?.forPartner ?? 0, error: false } });
  try {
    if (lock && now.readable) await move().moveAll(tell('locking'), stop);
    const { left, leftForPartner } = await move().checkAll((n) => n && tell('checking')(n), stop);
    const { readable } = await keyServer.info();
    set({ readable, move: { doing: null, left, forPartner: leftForPartner, error: false } });
    if (!readable && !left && !leftForPartner) {
      // Everything is locked and compared: from here on this phone doesn't believe anything readable.
      const keys = await coupleKeys();
      if (!(await keys!.flags()).strict) {
        clearPictures();
        await keys!.mark({ strict: true });
        await reloadVault();
      }
    }
  } catch (err) {
    console.warn('[move]', err);
    set({ move: { doing: null, left: now.move?.left ?? 0, forPartner: now.move?.forPartner ?? 0, error: true } });
  } finally {
    moving = false;
  }
}
