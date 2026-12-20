/** Words that set something off in the chat. Nothing in the app lists them: they're a surprise. */
export type Magic = 'love' | 'miss' | 'night' | 'morning' | 'kiss' | 'hug' | 'laugh' | 'sad' | 'party';

/** How long each one takes. Slow on purpose: it's liquid. */
export const SECONDS: Record<Magic, number> = {
  love: 10,
  miss: 7,
  night: 8,
  morning: 8,
  kiss: 7.4,
  hug: 6.8,
  laugh: 4.4,
  sad: 5.6,
  party: 7.5,
};
/** Seconds into the kiss effect when each kiss lands; the liquid ripples with it. */
export const KISS_AT = [1.6, 3, 4.4];
/** Seconds the liquid takes to change, and to turn back at the end. */
const slow = { rise: 2.4, fall: 2.2 };
export const TIDE: Record<Magic, { rise: number; fall: number }> = {
  love: { rise: 2.8, fall: 3 },
  miss: slow,
  night: slow,
  morning: slow,
  kiss: { rise: 1.8, fall: 1.8 },
  hug: { rise: 2.8, fall: 2.4 },
  laugh: { rise: 1.1, fall: 1.4 },
  sad: { rise: 1.6, fall: 1.8 },
  party: slow,
};

const WORDS: [Magic, string[]][] = [
  ['love', ['بحبك', 'بموت فيك', 'بموت فيكي', 'بعشقك', 'love you', 'love u', 'loveyou', 'luv you', 'luv u', 'لاف يو', 'ily', 'ilysm']],
  ['miss', ['واحشني', 'وحشاني', 'وحشتيني', 'وحشتني', 'وحشتينى', 'مفتقدك', 'مفتقداك', 'مفتقداكي', 'miss you', 'miss u', 'missing you', 'missed you']],
  ['night', ['تصبحي على خير', 'تصبح على خير', 'good night', 'goodnight', 'gn']],
  ['morning', ['صباح الخير', 'صباح النور', 'good morning', 'goodmorning']],
  ['kiss', ['بوسة', 'بوسه', 'امواه', 'مواه', 'kiss', 'kisses', 'mwah', 'muah']],
  ['hug', ['حضن', 'hug', 'hugs']],
  ['party', ['مبروك', 'الف مبروك', 'عيد ميلاد سعيد', 'happy birthday', 'congrats', 'congratulations']],
  ['sad', ['زعلان', 'زعلانة', 'متضايق', 'متضايقة', 'sad']],
];
const EMOJI: [Magic, string[]][] = [
  ['kiss', ['😘', '😗', '😚', '😙', '💋']],
  ['hug', ['🤗', '🫂']],
  ['laugh', ['😂', '🤣']],
  ['sad', ['😢', '😭']],
  ['party', ['🎉', '🥳']],
];

/** One spelling for what people write in many ways: أ/ا, ة/ه, ى/ي, marks, stretched letters, capitals. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0621-\u064A]+/g, ' ')
    .trim();
/** "بحبككككك" and "goooood" lose the stretch; a normal double letter stays. */
const unstretch = (text: string) => text.replace(/(.)\1{2,}/g, '$1');
const single = (text: string) => text.replace(/(.)\1+/g, '$1');

// Both with and without double letters, because a stretched "goooood" ends up as "god".
const PHRASES = WORDS.map(([magic, list]) => [magic, list.flatMap((w) => [` ${plain(w)} `, ` ${single(plain(w))} `])] as const);

export function findMagic(text: string | null): Magic | null {
  if (!text) return null;
  const words = plain(text);
  // "and I love you" is one word in Arabic, so a و in front is fine.
  const spaced = ` ${unstretch(words)} `;
  const loose = spaced.replace(/ و(?=[\u0621-\u064A]{3})/g, ' ');
  for (const [magic, list] of PHRASES) if (list.some((p) => spaced.includes(p) || loose.includes(p))) return magic;
  if (words.split(' ').some((w) => /^ا?(ه[اه]*){3,}$/.test(w) && !/[^اه]/.test(w))) return 'laugh';
  if (words.split(' ').some((w) => /^a?(ha+){3,}h?$/.test(w))) return 'laugh';
  for (const [magic, list] of EMOJI) if (list.some((e) => text.includes(e))) return magic;
  return null;
}
