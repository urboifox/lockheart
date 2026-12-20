/** "just now", "5m ago", "3h ago" for things that are at most a day old. */
export function formatAgo(iso: string, now = Date.now()): string {
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'just now';
  return min < 60 ? `${min}m ago` : `${Math.floor(min / 60)}h ago`;
}

export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86_400_000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  if (yesterday) return `Yesterday ${time}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** Short enough for a small card: "6:20 PM", "Yesterday", "14 Dec", "14 Dec 2025". */
export function formatCard(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (add: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + add).toDateString();
  if (d.toDateString() === day(0)) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === day(-1)) return 'Yesterday';
  if (d.toDateString() === day(1)) return 'Tomorrow';
  const year = d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const };
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...year });
}

export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** When a waiting drawing opens: "today 9:00 PM", "tomorrow 9:00 AM", "24 Dec, 12:00 AM". */
export function formatOpens(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `today ${time}`;
  if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString()) return `tomorrow ${time}`;
  const year = d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const };
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', ...year })}, ${time}`;
}

/** Day heading in the chat: "Today", "Yesterday", "Mon 3 Mar". */
export function formatDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return 'Yesterday';
  const year = d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const };
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...year });
}
