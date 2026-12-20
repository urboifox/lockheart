import type { Jar, Status } from '@lockheart/shared';
import { useSyncExternalStore } from 'react';

/** What the open app keeps up to date every few seconds, shared by the tab bar and the screens. */
type LiveState = { unread: number; partnerStatus: Status | null | undefined; jar: Jar | null };

let state: LiveState = { unread: 0, partnerStatus: undefined, jar: null };
let chatOpen = false;
const listeners = new Set<() => void>();
const chatListeners = new Set<() => void>();

export function setLive(patch: Partial<LiveState>) {
  const next = { ...state, ...patch };
  if (chatOpen) next.unread = 0;
  // The same one when nothing changed, so nobody draws it again.
  if (next.jar && state.jar && next.jar.hearts === state.jar.hearts && next.jar.opened === state.jar.opened) next.jar = state.jar;
  if (next.jar === state.jar && next.unread === state.unread && next.partnerStatus?.id === state.partnerStatus?.id && next.partnerStatus?.at === state.partnerStatus?.at) {
    if ((next.partnerStatus === undefined) === (state.partnerStatus === undefined)) return;
  }
  state = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useLive = () => useSyncExternalStore(subscribe, () => state);

/** True while the chat is on screen: no banner and no unread dot for what you're already reading. */
export const isChatOpen = () => chatOpen;
export function setChatOpen(open: boolean) {
  chatOpen = open;
  if (open) setLive({ unread: 0 });
}

/** Lets the open chat fetch right away when a push says there's a new message. */
export const pingChat = () => chatListeners.forEach((l) => l());
export function onChatPing(l: () => void) {
  chatListeners.add(l);
  return () => {
    chatListeners.delete(l);
  };
}

let focusMoment: string | null = null;
/** Asks the board to glide to this card the next time it's shown. */
export const showOnBoard = (id: string) => {
  focusMoment = id;
};
export const takeBoardFocus = () => {
  const id = focusMoment;
  focusMoment = null;
  return id;
};
