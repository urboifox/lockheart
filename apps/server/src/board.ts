import { BOARD_CARD } from '@lockheart/shared';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const GAP = 14;

/**
 * Where a new card goes: the first free spot on a sunflower spiral around the middle of the board,
 * so photos look scattered and never cover each other. Taller than wide, to suit a phone screen.
 */
export function freeSpot(taken: { x: number; y: number }[]): { x: number; y: number } {
  for (let n = 0; ; n++) {
    const r = 92 * Math.sqrt(n);
    const x = Math.round(Math.cos(n * GOLDEN_ANGLE) * r * 0.8);
    const y = Math.round(Math.sin(n * GOLDEN_ANGLE) * r * 1.7);
    const free = taken.every(
      (t) => Math.abs(t.x - x) >= BOARD_CARD.width + GAP || Math.abs(t.y - y) >= BOARD_CARD.height + GAP,
    );
    if (free) return { x, y };
  }
}

/** A slight tilt, like something pinned by hand: 1.5 to 6 degrees either way. */
export function randomTilt(): number {
  const deg = 1.5 + Math.random() * 4.5;
  return Math.round((Math.random() < 0.5 ? -deg : deg) * 10) / 10;
}
