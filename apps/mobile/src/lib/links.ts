/** A piece of a message; `url` when it's a link. */
export type Piece = { text: string; url?: string };

// With http(s) or www anything goes. Without, only endings people really share, so "ok.so" or "3.5.kg" stay words.
const LINK =
  /(?:https?:\/\/|www\.)[^\s<>"]+|(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:com|net|org|io|app|dev|me|co|gg|tv|ai|eg|uk|de|be|ly|link|shop|store|info|page|site)(?![\w-])(?:[/?#][^\s<>"]*)?/gi;

/** Punctuation after a link belongs to the sentence. A closing bracket only when it wasn't opened inside. */
function trimEnd(link: string): string {
  for (;;) {
    const last = link.at(-1)!;
    const loose = last === ')' && link.split(')').length > link.split('(').length;
    if (!loose && !/[.,!?;:'"*_~…،؛؟»”’\]}]/.test(last)) return link;
    link = link.slice(0, -1);
  }
}

/** Splits a message into words and links. */
export function findLinks(text: string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const link = trimEnd(m[0]);
    if (/^(?:https?:\/\/|www\.)$/i.test(link) || link.length < 4) continue;
    if (m.index > at) pieces.push({ text: text.slice(at, m.index) });
    pieces.push({ text: link, url: /^https?:\/\//i.test(link) ? link : `https://${link}` });
    at = m.index + link.length;
  }
  if (at < text.length || !pieces.length) pieces.push({ text: text.slice(at) });
  return pieces;
}
