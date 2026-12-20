import type { CoupleInfo, DailyQuestion, Message, Moment, MomentSecret, PastQuestion, Reaction, Todo, Voice } from '@lockheart/shared';
import { FILLER_DATE, isSealed, REACTIONS } from '@lockheart/shared';
import { lockText, openText, OURS, UNREADABLE } from './vault';

/** What the server holds, turned into what the screens show. Whatever isn't locked goes through unchanged. */

const json = <T>(text: string): T | null => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

async function openReaction(id: string, mine: boolean, reaction: string | null): Promise<Reaction | null> {
  if (!reaction) return null;
  const text = await openText({ kind: 'reaction', id, mine }, reaction);
  return (REACTIONS as readonly string[]).includes(text) ? (text as Reaction) : null;
}

async function openVoice(id: string, mine: boolean, voice: Voice): Promise<Voice> {
  if (!voice.sealed) return voice;
  const { sealed, ...rest } = voice;
  return { ...rest, wave: json<number[]>(await openText({ kind: 'wave', id, mine }, sealed)) ?? [] };
}

export async function openMessage(m: Message): Promise<Message> {
  const { id, fromMe: mine, replyTo } = m;
  const [text, voice, quote, yours, theirs] = await Promise.all([
    m.text == null ? null : openText({ kind: 'text', id, mine }, m.text),
    m.voice && openVoice(id, mine, m.voice),
    replyTo?.text == null ? null : openText({ kind: 'text', id: replyTo.id, mine: replyTo.fromMe }, replyTo.text),
    openReaction(id, true, m.reactions.mine),
    openReaction(id, false, m.reactions.theirs),
  ]);
  return { ...m, text, voice, replyTo: replyTo && { ...replyTo, text: quote && quote.slice(0, 160) }, reactions: { mine: yours, theirs } };
}

export const openMessages = async <T extends { items: Message[] }>(page: T): Promise<T> => ({
  ...page,
  items: await Promise.all(page.items.map(openMessage)),
});

export const openTodo = async (t: Todo): Promise<Todo> => ({
  ...t,
  title: await openText({ kind: 'todo', id: t.id, mine: OURS }, t.title),
});

export async function openMoment(m: Moment): Promise<Moment> {
  const text = await openText({ kind: 'moment', id: m.id, mine: OURS }, m.title);
  if (!isSealed(m.title)) return { ...m, title: text };
  const secret = json<MomentSecret>(text);
  return secret ? { ...m, ...secret } : { ...m, title: UNREADABLE };
}

/** Title, date and color go together in one locked piece. */
export async function lockMoment(id: string, secret: MomentSecret) {
  const title = await lockText({ kind: 'moment', id, mine: OURS }, JSON.stringify(secret));
  return isSealed(title)
    ? { title, date: FILLER_DATE }
    : { title: secret.title, date: secret.date, ...(secret.color ? { color: secret.color } : {}) };
}

const answer = (day: string, mine: boolean, text: string | null) =>
  text == null ? null : openText({ kind: 'answer', id: day, mine }, text);
export const openQuestion = async (q: DailyQuestion): Promise<DailyQuestion> => ({
  ...q,
  mine: await answer(q.day, true, q.mine),
  theirs: await answer(q.day, false, q.theirs),
});
export const openPast = async (q: PastQuestion): Promise<PastQuestion> => ({
  ...q,
  mine: (await answer(q.day, true, q.mine))!,
  theirs: (await answer(q.day, false, q.theirs))!,
});

type Place = { lat: number; lng: number };
const RAD = Math.PI / 180;
function kmBetween(a: Place, b: Place) {
  const h =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lng - a.lng) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Two decimals are about a kilometre: your partner's phone never gets your exact spot either. */
const roughly = (p: Place): Place => ({ lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 });

export async function lockPlace(exact: Place, before: string | null) {
  const place = roughly(exact);
  const old = before ? json<Place>(before) : null;
  return {
    text: JSON.stringify(place),
    locked: await lockText({ kind: 'place', id: '', mine: true }, JSON.stringify(place)),
    moved: !old || kmBetween(old, place) >= 1,
  };
}

export async function openCouple(c: CoupleInfo): Promise<CoupleInfo> {
  const { places, countdown } = c;
  const label = countdown.label && (await openText({ kind: 'countdown', id: '', mine: OURS }, countdown.label));
  let { distanceKm } = c;
  if (places?.mine && places.partner) {
    const mine = json<Place>(await openText({ kind: 'place', id: '', mine: true }, places.mine));
    const theirs = json<Place>(await openText({ kind: 'place', id: '', mine: false }, places.partner));
    if (mine && theirs) distanceKm = Math.round(kmBetween(mine, theirs));
  }
  return { ...c, distanceKm, countdown: { ...countdown, label } };
}
