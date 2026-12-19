/**
 * Geometry for the special brushes, as plain SVG path strings (no native code), so the canvas,
 * the preview and the PNG export all draw them the same way.
 */
import type { Point } from './drawing';

export type ShapeKind = 'heart' | 'circle' | 'star' | 'line';
export const SHAPES: ShapeKind[] = ['heart', 'circle', 'star', 'line'];

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The app's heart as absolute cubic curves in a 24×24 box (same outline as the heart icon):
 * a start point, then [c1x, c1y, c2x, c2y, x, y] per curve.
 */
const HEART_START: [number, number] = [12, 21];
const HEART_CURVES: number[][] = [
  [12, 21, 4.5, 16.4, 2.4, 11.7],
  [0.9, 8.4, 2.9, 4.5, 6.6, 4.5],
  [8.7, 4.5, 10.2, 5.7, 12, 7.6],
  [13.8, 5.7, 15.3, 4.5, 17.4, 4.5],
  [21.1, 4.5, 23.1, 8.4, 21.6, 11.7],
  [19.5, 16.4, 12, 21, 12, 21],
];
/** Visual center of the heart in its 24 box (its body sits a little low). */
const HEART_CX = 12;
const HEART_CY = 12.6;

/** Heart outline mapped through a point transform. */
function heartPath(map: (x: number, y: number) => [number, number]): string {
  const [sx, sy] = map(...HEART_START);
  let d = `M${r1(sx)} ${r1(sy)}`;
  for (const [a, b, c, e, x, y] of HEART_CURVES) {
    const p1 = map(a!, b!);
    const p2 = map(c!, e!);
    const p = map(x!, y!);
    d += ` C${r1(p1[0])} ${r1(p1[1])} ${r1(p2[0])} ${r1(p2[1])} ${r1(p[0])} ${r1(p[1])}`;
  }
  return d + ' Z';
}

/** A filled heart `size` px wide centered at (x, y), turned by `deg` degrees. */
export function heartStamp(x: number, y: number, size: number, deg: number): string {
  const k = size / 24;
  const t = (deg * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  return heartPath((hx, hy) => {
    const dx = (hx - HEART_CX) * k;
    const dy = (hy - HEART_CY) * k;
    return [x + dx * cos - dy * sin, y + dx * sin + dy * cos];
  });
}

/** Heart size for a brush size (the three sizes give small, medium and large hearts). */
export const heartSizeFor = (brush: number) => Math.round(brush * 1.6 + 10);

/**
 * Stamps hearts along a finger path, evenly spaced, each tilted a little left or right so the
 * trail looks hand-placed. Feed it points as they come in; `d` is the whole trail so far.
 */
export class HeartTrail {
  private last: Point | null = null;
  private travelled = 0;
  private count = 0;
  d = '';

  constructor(private size: number) {}

  add(p: Point): boolean {
    if (!this.last) {
      this.last = p;
      this.stamp(p);
      return true;
    }
    const spacing = this.size * 1.15;
    let added = false;
    let from = this.last;
    let dist = Math.hypot(p.x - from.x, p.y - from.y);
    // Walk along the segment, dropping a heart every `spacing` px (fast swipes still get even hearts).
    while (this.travelled + dist >= spacing) {
      const need = spacing - this.travelled;
      const k = need / dist;
      const q = { x: from.x + (p.x - from.x) * k, y: from.y + (p.y - from.y) * k };
      this.stamp(q);
      added = true;
      from = q;
      dist = Math.hypot(p.x - from.x, p.y - from.y);
      this.travelled = 0;
    }
    this.travelled += dist;
    this.last = p;
    return added;
  }

  private stamp(p: Point) {
    // Alternate ±10° plus a small fixed wobble (deterministic, so redraws never shift).
    const tilt = (this.count % 2 ? 10 : -10) + Math.sin(this.count * 12.9898) * 6;
    this.count++;
    this.d += (this.d ? ' ' : '') + heartStamp(p.x, p.y, this.size, tilt);
  }
}

/**
 * Outline of a shape dragged from `a` to `b`. Heart, circle and star keep their proportions
 * (the drag sets the size, from the corner you started at); a line goes exactly from a to b.
 */
export function shapePath(kind: ShapeKind, a: Point, b: Point): string {
  if (kind === 'line') return `M${r1(a.x)} ${r1(a.y)} L${r1(b.x)} ${r1(b.y)}`;
  const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 4);
  const x0 = b.x >= a.x ? a.x : a.x - side;
  const y0 = b.y >= a.y ? a.y : a.y - side;
  const cx = x0 + side / 2;
  const cy = y0 + side / 2;
  const r = side / 2;

  if (kind === 'circle') {
    const k = 0.5523 * r; // cubic approximation of a quarter circle
    return [
      `M${r1(cx)} ${r1(cy - r)}`,
      `C${r1(cx + k)} ${r1(cy - r)} ${r1(cx + r)} ${r1(cy - k)} ${r1(cx + r)} ${r1(cy)}`,
      `C${r1(cx + r)} ${r1(cy + k)} ${r1(cx + k)} ${r1(cy + r)} ${r1(cx)} ${r1(cy + r)}`,
      `C${r1(cx - k)} ${r1(cy + r)} ${r1(cx - r)} ${r1(cy + k)} ${r1(cx - r)} ${r1(cy)}`,
      `C${r1(cx - r)} ${r1(cy - k)} ${r1(cx - k)} ${r1(cy - r)} ${r1(cx)} ${r1(cy - r)} Z`,
    ].join(' ');
  }
  if (kind === 'star') {
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.45 : r;
      const t = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(`${i ? 'L' : 'M'}${r1(cx + rr * Math.cos(t))} ${r1(cy + 0.06 * r + rr * Math.sin(t))}`);
    }
    return pts.join(' ') + ' Z';
  }
  // Heart: the 24 box (outline spans x 0.9–23.1, y 4.5–21) fitted into the dragged square.
  const k = side / 22.2;
  return heartPath((hx, hy) => [x0 + (hx - 0.9) * k, y0 + (hy - 4.5) * k + (side - 16.5 * k) / 2]);
}
