import {
  BlendMode,
  Skia,
  VertexMode,
  type SkCanvas,
  type SkColor,
  type SkPaint,
  type SkPoint,
  type SkVertices,
} from '@shopify/react-native-skia';

/**
 * A glowing line as a band of triangles. Painting a long path costs more with every point; here the
 * finished part is baked into small pieces that cost nearly nothing to draw again, and only the last
 * bit near the finger is new in each frame.
 */
export type Ribbon = {
  /** Baked pieces: glow, color and bright middle of each. */
  baked: SkVertices[][];
  /** Points not baked yet (x, y, …). Unless it's the very start, the first one is only there for its direction. */
  open: number[];
  start: boolean;
};

/** How far from the middle, and how strong there. */
type Profile = { at: number; alpha: number }[];
type Rgb = [number, number, number];
const GLOW: Profile = [
  { at: 0, alpha: 0.38 },
  { at: 6, alpha: 0.34 },
  { at: 10, alpha: 0.19 },
  { at: 15, alpha: 0.07 },
  { at: 22, alpha: 0 },
];
// The last step to 0 makes the edge smooth.
const COLOR: Profile = [
  { at: 0, alpha: 1 },
  { at: 3.8, alpha: 1 },
  { at: 4.8, alpha: 0 },
];
const MIDDLE: Profile = [
  { at: 0, alpha: 1 },
  { at: 1.1, alpha: 1 },
  { at: 2.3, alpha: 0 },
];
const WHITE: Rgb = [1, 0.953, 0.969];

const STEP = 5;
const PIECE = 28;
/** A sharper turn than this (radians) gets a round corner. */
const SHARP = 0.4;

type Mesh = { points: SkPoint[]; colors: SkColor[]; indices: number[] };

/** Part of a circle, for the round ends and corners. */
const fan = (m: Mesh, x: number, y: number, from: number, to: number, profile: Profile, tones: SkColor[]) => {
  'worklet';
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 0.35));
  const n = profile.length;
  for (let k = 0; k <= steps; k++) {
    const a = from + ((to - from) * k) / steps;
    const first = m.points.length;
    for (let c = 0; c < n; c++) {
      m.points.push({ x: x + Math.cos(a) * profile[c]!.at, y: y + Math.sin(a) * profile[c]!.at });
      m.colors.push(tones[c]!);
      if (k && c) m.indices.push(first + c - 1, first + c, first + c - n, first + c - 1, first + c - n, first + c - n - 1);
    }
  }
};

/** Straight across the line, from one edge to the other. */
const across = (m: Mesh, x: number, y: number, direction: number, profile: Profile, tones: SkColor[], join: boolean) => {
  'worklet';
  const n = profile.length;
  const all = 2 * n - 1;
  const first = m.points.length;
  const dx = -Math.sin(direction);
  const dy = Math.cos(direction);
  for (let c = 0; c < all; c++) {
    const i = Math.abs(c - n + 1);
    const at = c < n - 1 ? -profile[i]!.at : profile[i]!.at;
    m.points.push({ x: x + dx * at, y: y + dy * at });
    m.colors.push(tones[i]!);
    if (join && c) m.indices.push(first + c - 1, first + c, first + c - all, first + c - 1, first + c - all, first + c - all - 1);
  }
};

/** The line from point `from` to point `to`. `head`, `tail`: with a round end. */
const build = (p: number[], from: number, to: number, head: boolean, tail: boolean, profile: Profile, [r, g, b]: Rgb) => {
  'worklet';
  const tones: SkColor[] = [];
  for (let c = 0; c < profile.length; c++) tones.push(Float32Array.of(r, g, b, profile[c]!.alpha));
  const last = p.length / 2 - 1;
  const direction = (i: number) => {
    'worklet';
    return Math.atan2(p[i * 2 + 3]! - p[i * 2 + 1]!, p[i * 2 + 2]! - p[i * 2]!);
  };
  const turn = (a: number, d: number) => {
    'worklet';
    const t = d - a;
    return t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t;
  };
  const m: Mesh = { points: [], colors: [], indices: [] };
  let before = from > 0 ? direction(from - 1) : direction(from);
  for (let i = from; i < to; i++) {
    const x = p[i * 2]!;
    const y = p[i * 2 + 1]!;
    const now = direction(i);
    const bend = turn(before, now);
    if (i === from && head) fan(m, x, y, now + Math.PI / 2, now + Math.PI * 1.5, profile, tones);
    if (Math.abs(bend) > SHARP) {
      const side = bend > 0 ? -Math.PI / 2 : Math.PI / 2;
      fan(m, x, y, before + side, before + bend + side, profile, tones);
      across(m, x, y, now, profile, tones, false);
    } else if (i === from) across(m, x, y, before + bend / 2, profile, tones, false);
    const next = i + 1 < last ? turn(now, direction(i + 1)) : 0;
    across(m, p[i * 2 + 2]!, p[i * 2 + 3]!, Math.abs(next) > SHARP ? now : now + next / 2, profile, tones, true);
    before = now;
  }
  if (tail) fan(m, p[to * 2]!, p[to * 2 + 1]!, before - Math.PI / 2, before + Math.PI / 2, profile, tones);
  return Skia.MakeVertices(VertexMode.Triangles, m.points, null, m.colors, m.indices);
};

const piece = (p: number[], start: boolean, to: number, tail: boolean, color: Rgb) => {
  'worklet';
  const from = start ? 0 : 1;
  return [
    build(p, from, to, start, tail, GLOW, color),
    build(p, from, to, start, tail, COLOR, color),
    build(p, from, to, start, tail, MIDDLE, WHITE),
  ];
};

/** Adds the curve as short straight steps. */
const curve = (p: number[], x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) => {
  'worklet';
  const steps = Math.max(1, Math.min(40, Math.ceil((Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) / STEP)));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const j = 1 - k;
    const x = j * j * x0 + 2 * j * k * cx + k * k * x1;
    const y = j * j * y0 + 2 * j * k * cy + k * k * y1;
    if (Math.hypot(x - p[p.length - 2]!, y - p[p.length - 1]!) > 0.05) p.push(x, y);
  }
};

export const newRibbon = (x: number, y: number): Ribbon => {
  'worklet';
  return { baked: [], open: [x, y], start: true };
};

/** Goes on with a curve that won't change anymore. */
export const extend = (r: Ribbon, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, color: Rgb) => {
  'worklet';
  curve(r.open, x0, y0, cx, cy, x1, y1);
  const count = r.open.length / 2;
  if (count < PIECE) return;
  // Up to the last point whose next one is known, so the pieces fit together exactly.
  const to = count - 2;
  r.baked.push(piece(r.open, r.start, to, false, color));
  r.open = r.open.slice((to - 1) * 2);
  r.start = false;
};

/** What isn't baked yet, up to where the line ends right now. */
export const loose = (r: Ribbon, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, color: Rgb) => {
  'worklet';
  const p = r.open.slice();
  curve(p, x0, y0, cx, cy, x1, y1);
  // Only a dot so far.
  if (p.length === 2) p.push(p[0]! + 0.1, p[1]!);
  return piece(p, r.start, p.length / 2 - 1, true, color);
};

/** All the glow first, then all the color, then the middle: so a line can cross itself. */
export const drawRibbon = (canvas: SkCanvas, paint: SkPaint, pieces: SkVertices[][]) => {
  'worklet';
  for (let layer = 0; layer < 3; layer++) {
    for (const p of pieces) canvas.drawVertices(p[layer]!, BlendMode.Modulate, paint);
  }
};
