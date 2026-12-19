import type { Moment } from '@lockheart/shared';
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { API_URL } from './config';

/** The board's cards, shared by the board, the viewer and the form. Newest date first. */
let moments: Moment[] | null = null;
// Goes up with every local change, so an answer that was already on its way can't undo it.
let version = 0;
const listeners = new Set<() => void>();

function set(next: Moment[] | null) {
  moments = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useMoments = () => useSyncExternalStore(subscribe, () => moments);

const same = (a: Moment, b: Moment) => a.title === b.title && a.date === b.date && a.color === b.color && a.x === b.x && a.y === b.y && a.photo?.version === b.photo?.version;

/** A card's photo for expo-image. The version is part of the name, so a replaced photo is never shown from the cache. */
export function momentImage(m: Moment, kind: 'image' | 'thumb', headers: Record<string, string>) {
  const version = m.photo?.version ?? '';
  return {
    uri: `${API_URL}/moments/${m.id}/${kind}?v=${version}`,
    headers,
    cacheKey: `moment-${kind === 'thumb' ? 'thumb-' : ''}${m.id}-${version}`,
  };
}

export async function refreshMoments(): Promise<void> {
  const v = version;
  const { items } = await api.moments();
  if (v !== version) return;
  const prev = moments;
  if (prev && prev.length === items.length && items.every((m, i) => prev[i]!.id === m.id && same(prev[i]!, m))) return;
  set(items);
}

export function putMoment(m: Moment) {
  version++;
  set([...(moments ?? []).filter((x) => x.id !== m.id), m].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)));
}

export async function moveMoment(m: Moment, position: { x: number; y: number }): Promise<void> {
  putMoment({ ...m, ...position, placedAt: new Date().toISOString() });
  try {
    await api.updateMoment(m.id, { position });
  } catch (err) {
    putMoment(m);
    throw err;
  } finally {
    version++;
  }
}

export async function removeMoment(id: string): Promise<void> {
  await api.deleteMoment(id);
  version++;
  set((moments ?? []).filter((m) => m.id !== id));
}

/** Signing out or leaving the couple: forget everything. */
export function clearMoments() {
  version++;
  set(null);
}
