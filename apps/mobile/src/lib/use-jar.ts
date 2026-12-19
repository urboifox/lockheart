import type { JarEvent, OpenedJar } from '@lockheart/shared';
import { useCallback, useRef, useState } from 'react';
import { useSocket } from './use-socket';

const NOBODY = { here: false, ready: false, shaking: false };

/** Opening the full jar together: who is here, who holds it, and the moment it pops on both phones. */
export function useJar(full: boolean, onPop: (opened: OpenedJar) => void) {
  const [partner, setPartner] = useState(NOBODY);
  const [ready, setReady] = useState(false);
  const wanted = useRef(false);
  const { state, say } = useSocket<{ ready: boolean }, JarEvent>(
    '/touch?room=jar',
    {
      open: () => {
        if (wanted.current) say({ ready: true });
      },
      event: (event) => {
        if (event.type === 'state') return setPartner({ here: event.here, ready: event.ready, shaking: event.shaking });
        wanted.current = false;
        setReady(false);
        onPop({ hearts: event.hearts, opened: event.opened, memory: event.memory });
      },
      lost: (left) => {
        setPartner(NOBODY);
        // You may still be holding it when only the connection dropped.
        if (!left) return;
        wanted.current = false;
        setReady(false);
      },
    },
    full,
  );
  const hold = useCallback(
    (down: boolean) => {
      if (wanted.current === down) return;
      wanted.current = down;
      setReady(down);
      say({ ready: down });
    },
    [say],
  );
  return { state, partner, ready, hold };
}
