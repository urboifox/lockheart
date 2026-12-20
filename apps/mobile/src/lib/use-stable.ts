import { useLayoutEffect, useState } from 'react';

type Functions = Record<string, (...args: never[]) => unknown>;

function makeStable<T extends Functions>(first: T) {
  let latest = first;
  const same = Object.fromEntries(Object.keys(first).map((name) => [name, (...args: never[]) => latest[name]!(...args)])) as T;
  return {
    same,
    update(now: T) {
      latest = now;
    },
  };
}

/**
 * The same functions for as long as the screen lives, always doing what the newest ones do. For the rows of a long
 * list: with new functions on every change of the screen, `memo` is no use and every row is built again.
 */
export function useStable<T extends Functions>(now: T): T {
  const [stable] = useState(() => makeStable(now));
  useLayoutEffect(() => stable.update(now));
  return stable.same;
}
