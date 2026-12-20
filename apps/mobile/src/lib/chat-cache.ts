import type { Message } from '@lockheart/shared';
import { File, Paths } from 'expo-file-system';

/** The newest messages, kept on the phone so the chat is there the moment you open it. */
export type CachedChat = { items: Message[]; readAt: string | null; deliveredAt: string | null };

const KEEP = 40;
const file = () => new File(Paths.cache, 'chat.json');

export function loadChat(): CachedChat | null {
  try {
    const f = file();
    return f.exists ? (JSON.parse(f.textSync()) as CachedChat) : null;
  } catch {
    return null;
  }
}

export function saveChat(chat: CachedChat) {
  try {
    // At once: written later, it could bring the messages back after signing out.
    file().writeSync(JSON.stringify({ ...chat, items: chat.items.slice(0, KEEP) }));
  } catch (err) {
    console.warn('[chat] could not keep the messages', err);
  }
}

/** Signing out or leaving the couple: forget them. */
export function clearChat() {
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // Nothing there.
  }
}
