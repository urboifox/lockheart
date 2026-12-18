import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { api } from './api';
import { getString, setString } from './kv';

/**
 * Detects, from real evidence, that this phone is blocking Lockheart in the background.
 *
 * Every drawing push that reaches the background handler is recorded. When the app opens and has
 * to put a drawing on the lock screen that was sent minutes ago, but whose push never reached the
 * handler, the phone held it back (battery saver / background limits). Only then is the
 * "Allow background activity" pill shown. The next push that does arrive in the background clears it.
 */

const PUSHED_KEY = 'lastPushedDrawing';
const MISS_KEY = 'bgMissAt';
const HIDE_KEY = 'batteryNoteHidden';
/** A push normally lands within seconds; older than this and still not received = held back. */
const GRACE_MS = 3 * 60_000;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Called from the push handler (also headless) for every drawing push. */
export async function recordPushedDrawing(id: string): Promise<void> {
  await setString(PUSHED_KEY, id);
  if (await getString(MISS_KEY)) {
    await setString(MISS_KEY, null);
    notify();
  }
}

/**
 * Called after the app (on open) had to apply the partner's latest drawing itself.
 * `pushReady`: this phone has a push token, so a push was expected.
 */
export async function checkMissedPush(pushReady: boolean): Promise<void> {
  if (!pushReady) return;
  const { drawing } = await api.latestDrawing();
  if (!drawing) return;
  const sentAt = new Date(drawing.sentAt ?? drawing.createdAt).getTime();
  if (Date.now() - sentAt < GRACE_MS) return; // push may still be on its way
  if ((await getString(PUSHED_KEY)) === drawing.id) return; // push arrived; applying failed for another reason
  await setString(MISS_KEY, String(Date.now()));
  notify();
}

export const hideBackgroundNote = async () => {
  await setString(HIDE_KEY, '1');
  notify();
};

/** True when a held-back push was detected and the note wasn't dismissed. */
export function useBackgroundMissed(): boolean {
  const [missed, setMissed] = useState(false);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      const [miss, hidden] = await Promise.all([getString(MISS_KEY), getString(HIDE_KEY)]);
      if (alive) setMissed(!!miss && hidden !== '1');
    };
    void read();
    listeners.add(read);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void read());
    return () => {
      alive = false;
      listeners.delete(read);
      sub.remove();
    };
  }, []);
  return missed;
}
