import type { Finger, Ink, TouchEvent } from '@lockheart/shared';
import { useCallback, useRef, useState } from 'react';
import { isEncrypted, lockText, openText } from './crypt/vault';
import { useSocket } from './use-socket';

const safeInk = (text: string): Ink | null => {
  try {
    return JSON.parse(text) as Ink;
  } catch {
    return null;
  }
};

const SEND_MS = 33;

type Message = { at?: Finger | null; draw?: boolean; keep?: boolean; ink?: Ink; locked?: { n: number; end?: boolean; text: string } };

/** The live line for Touch. */
export function useTouch(on: {
  touch: (at: Finger | null) => void;
  kiss: () => void;
  mode: (draw: boolean) => void;
  keep: (keep: boolean) => void;
  /** `again`: a whole line from before you came (back), `mine` if it's your own. */
  ink: (ink: Ink, again: boolean, mine: boolean) => void;
}) {
  const [partnerHere, setPartnerHere] = useState(false);
  const finger = useRef<Finger | null>(null);
  const drawing = useRef(false);
  const keeping = useRef(false);
  const lastSent = useRef(0);
  const locking = useRef(Promise.resolve());
  const opening = useRef(Promise.resolve());
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const gone = () => {
    on.mode(false);
    on.touch(null);
  };
  const { state, say } = useSocket<Message, TouchEvent>('/touch', {
    open: () => {
      if (drawing.current) say({ draw: true });
      if (finger.current) say({ at: finger.current });
    },
    event: (event) => {
      if (event.type === 'partner') {
        setPartnerHere(event.here);
        if (!event.here) gone();
        // Alone, and the server may have forgotten it. With your partner there, it says what goes.
        if (!event.here && keeping.current) say({ keep: true });
      } else if (event.type === 'touch') on.touch(event.at);
      else if (event.type === 'mode') on.mode(event.draw);
      else if (event.type === 'keep') {
        keeping.current = event.keep;
        on.keep(event.keep);
      } else if (event.type === 'ink') {
        const { ink, again, mine } = event;
        // With your key on, a line that isn't locked isn't your partner's.
        void isEncrypted().then((locked) => locked || on.ink(ink, !!again, !!mine));
      } else if (event.type === 'locked') {
        const { n, text, again, mine } = event;
        // In the order they came, or a line would jump.
        opening.current = opening.current
          .then(async () => {
            const ink = safeInk(await openText({ kind: 'ink', id: String(n), mine: !!mine }, text));
            if (ink) on.ink(ink, !!again, !!mine);
          })
          .catch(() => {});
      } else if (event.type === 'kiss') on.kiss();
    },
    lost: (left) => {
      if (left) {
        clearTimeout(later.current);
        later.current = undefined;
        finger.current = null;
      }
      setPartnerHere(false);
      gone();
    },
  });

  const move = useCallback(
    (at: Finger | null) => {
      finger.current = at;
      const flush = () => {
        clearTimeout(later.current);
        later.current = undefined;
        lastSent.current = Date.now();
        say({ at: finger.current });
      };
      const wait = SEND_MS - (Date.now() - lastSent.current);
      // Lifting goes out right away; moves at most 30 times a second, the last one always.
      if (!at || wait <= 0) flush();
      else later.current ??= setTimeout(flush, wait);
    },
    [say],
  );

  /** Whether your own finger draws. Kept for when the line drops and comes back. */
  const setDraw = useCallback(
    (draw: boolean) => {
      drawing.current = draw;
      say({ draw });
    },
    [say],
  );

  /** Whether lines stay, on both phones. It changes when the server tells both of you. */
  const setKeep = useCallback((keep: boolean) => say({ keep }), [say]);

  /** The next piece of the line you're drawing. */
  const sendInk = useCallback(
    (ink: Ink) => {
      locking.current = locking.current
        .then(async () => {
          if (!(await isEncrypted())) return say({ ink });
          const text = await lockText({ kind: 'ink', id: String(ink.n), mine: true }, JSON.stringify(ink));
          say({ locked: { n: ink.n, text, ...(ink.end ? { end: true } : {}) } });
        })
        .catch(() => {});
    },
    [say],
  );

  return { state, partnerHere, move, setDraw, setKeep, sendInk };
}
