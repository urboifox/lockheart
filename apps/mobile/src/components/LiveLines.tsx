import type { Ink } from '@lockheart/shared';
import {
  Canvas,
  createPicture,
  Picture,
  Skia,
  type SkPicture,
  type SkVertices,
  type SkImage,
  type SkSurface,
} from '@shopify/react-native-skia';
import { useCallback, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { drawRibbon, extend, loose, newRibbon, type Ribbon } from '../lib/ribbon';

/** Unless it stays, a line is gone this long after the finger lifted; the last second it fades. */
const GONE_MS = 5000;
const FADE_MS = 1000;
/** A very long line goes on as a new one, so its start can fade too. */
const MAX_POINTS = 900;
const SEND_MS = 40;
/** Numbers in one message at most, three per point. */
const MAX_SEND = 240;
/** Your partner's lines run this far behind, so a short hiccup on the way doesn't show. */
const BEHIND_MS = 90;
/** Positions travel as whole numbers: this many to the width of the sender's screen. */
const UNIT = 10_000;
/** Lines from before you came are drawn this many times faster. */
const FAST = 12;
const DENSITY = PixelRatio.get();

type Stroke = {
  n: number;
  mine: boolean;
  /** The smooth part, up to halfway the last two points. */
  body: Ribbon;
  midX: number;
  midY: number;
  /** The last bit, once it's finished. */
  end: SkVertices[] | null;
  points: number;
  /** The last point, and where the line ends right now. */
  x: number;
  y: number;
  tipX: number;
  tipY: number;
  /** Your partner's points that still have to be drawn (x, y, t), and how far it has played. */
  queue: number[];
  clock: number;
  lastT: number;
  playing: boolean;
  over: boolean;
  endedAt: number;
  /** Came as a whole, from before you were here. */
  again: boolean;
};
/** Your line on its way to your partner: the points not sent yet. */
type Out = { n: number; p: number[]; from: number; sent: number; over: boolean };
type Board = {
  /** Being drawn, or on their way out. */
  strokes: Stroke[];
  out: Out[];
  next: number;
  /** Whether finished lines stay. Each is painted once onto `sheet`, and `still` is how that looks now: one image, however many lines. */
  keep: boolean;
  kept: { n: number; mine: boolean }[];
  sheet: SkSurface | null;
  still: SkImage | null;
  /** The ones that stayed until now, fading together. */
  leaving: { image: SkImage; at: number } | null;
};

/** Yours are a slightly cooler pink, like your fingerprint. */
const MINE: [number, number, number] = [0.957, 0.408, 0.651];
const THEIRS: [number, number, number] = [0.961, 0.353, 0.514];

const begin = (n: number, mine: boolean, x: number, y: number, t: number): Stroke => {
  'worklet';
  return {
    n,
    mine,
    body: newRibbon(x, y),
    midX: x,
    midY: y,
    end: null,
    points: 1,
    x,
    y,
    tipX: x + 0.1,
    tipY: y,
    queue: [],
    clock: t,
    lastT: t,
    playing: false,
    over: false,
    endedAt: 0,
    again: false,
  };
};

const add = (s: Stroke, x: number, y: number) => {
  'worklet';
  const midX = (s.x + x) / 2;
  const midY = (s.y + y) / 2;
  extend(s.body, s.midX, s.midY, s.x, s.y, midX, midY, s.mine ? MINE : THEIRS);
  s.midX = midX;
  s.midY = midY;
  s.x = x;
  s.y = y;
  s.tipX = x;
  s.tipY = y;
  s.points++;
};

const lastBit = (s: Stroke) => {
  'worklet';
  return loose(s.body, s.midX, s.midY, s.x, s.y, s.tipX, s.tipY, s.mine ? MINE : THEIRS);
};

const finish = (s: Stroke) => {
  'worklet';
  s.end = lastBit(s);
  s.endedAt = Date.now();
};

/** Draws what your partner sent at the speed they drew it, a moment later. */
const play = (s: Stroke, dt: number) => {
  'worklet';
  const q = s.queue;
  const last = q.length ? q[q.length - 1]! : s.clock;
  const lag = last - s.clock;
  if (!s.playing && !s.over && lag < BEHIND_MS) return;
  s.playing = true;
  // Too far behind: a bit faster until it has caught up, never a jump.
  s.clock = Math.min(last, s.clock + dt * (1 + Math.min(2, Math.max(0, lag - BEHIND_MS * 1.6) / 250)));
  let done = 0;
  while (done < q.length && q[done + 2]! <= s.clock) {
    add(s, q[done]!, q[done + 1]!);
    s.lastT = q[done + 2]!;
    done += 3;
  }
  if (done) q.splice(0, done);
  if (q.length) {
    const k = (s.clock - s.lastT) / Math.max(1, q[2]! - s.lastT);
    s.tipX = s.x + (q[0]! - s.x) * k;
    s.tipY = s.y + (q[1]! - s.y) * k;
  } else if (s.over) finish(s);
};

// These stay outside the hook: inside, React Compiler pulls small callbacks out of the worklets, and they break.

/** The line you're drawing right now. */
const current = (b: Board) => {
  'worklet';
  return b.strokes.findLast((s) => s.mine && !s.again && !s.endedAt);
};

/** What goes out now: every line's new points, at most every SEND_MS, and its end right away. */
const collect = (b: Board, a: number) => {
  'worklet';
  const now = Date.now();
  const inks: Ink[] = [];
  for (const o of b.out) {
    if (!o.over && (!o.p.length || now - o.sent < SEND_MS)) continue;
    const p = o.p.splice(0, MAX_SEND);
    o.sent = now;
    const ink: Ink = { n: o.n, a, p };
    if (o.over && !o.p.length) {
      ink.end = true;
      o.n = -1;
    }
    inks.push(ink);
  }
  if (inks.length) b.out = b.out.filter((o) => o.n >= 0);
  return inks;
};

/** Paints finished lines onto the ones that are already there. */
const settle = (b: Board, done: Stroke[], width: number, height: number) => {
  'worklet';
  if (!b.sheet) {
    b.sheet = Skia.Surface.MakeOffscreen(Math.ceil(width * DENSITY), Math.ceil(height * DENSITY));
    b.sheet?.getCanvas().scale(DENSITY, DENSITY);
  }
  if (!b.sheet) return false;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color('#FFFFFF'));
  for (const s of done) drawRibbon(b.sheet.getCanvas(), paint, s.end ? [...s.body.baked, s.end] : s.body.baked);
  b.sheet.flush();
  b.still = b.sheet.makeImageSnapshot();
  return true;
};

const advance = (b: Board, dt: number, width: number, height: number) => {
  'worklet';
  const now = Date.now();
  for (const s of b.strokes) if ((!s.mine || s.again) && !s.endedAt) play(s, dt);
  if (b.leaving && now - b.leaving.at > FADE_MS) b.leaving = null;
  if (!b.keep) {
    b.strokes = b.strokes.filter((s) => !s.endedAt || now - s.endedAt < GONE_MS);
    return;
  }
  const done = b.strokes.filter((s) => s.endedAt);
  if (!done.length || !settle(b, done, width, height)) return;
  for (const s of done) b.kept.push({ n: s.n, mine: s.mine });
  b.strokes = b.strokes.filter((s) => !s.endedAt);
};

/**
 * The lines of both of you. They're drawn apart from the rest of the app, so nothing else going on
 * can hold them up. `send` gets your points in small batches; your partner's go into `receive`.
 */
export function useLines(size: { width: number; height: number }, drawing: boolean, send: (ink: Ink) => void, onBegin: () => void) {
  const { width, height } = size;
  // A new start every visit, so your partner never mixes up two lines.
  const [start] = useState<Board>(() => ({
    strokes: [],
    out: [],
    next: Math.floor(Math.random() * 1e9),
    keep: false,
    kept: [],
    sheet: null,
    still: null,
    leaving: null,
  }));
  // Changed in place, only on the UI thread; `tick` says when to draw again.
  const board = useSharedValue<Board>(start);
  const tick = useSharedValue(0);

  useFrameCallback((frame) => {
    'worklet';
    const b = board.get();
    for (const ink of collect(b, height / width)) scheduleOnRN(send, ink);
    if (!b.strokes.length && !b.leaving) return;
    advance(b, Math.min(frame.timeSincePreviousFrame ?? 16, 100), width, height);
    tick.set(tick.get() + 1);
  });

  const pan = usePanGesture({
    enabled: drawing,
    minDistance: 0,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    onBegin: (e) => {
      'worklet';
      const b = board.get();
      const now = Date.now();
      b.strokes.push(begin(b.next, true, e.x, e.y, 0));
      b.out.push({ n: b.next++, p: toSend(e.x, e.y, 0, width, height), from: now, sent: 0, over: false });
      scheduleOnRN(onBegin);
    },
    onUpdate: (e) => {
      'worklet';
      const b = board.get();
      const now = Date.now();
      let s = current(b);
      let o = b.out[b.out.length - 1];
      if (!s || !o || Math.hypot(e.x - s.x, e.y - s.y) < 1) return;
      if (s.points >= MAX_POINTS) {
        finish(s);
        o.over = true;
        s = begin(b.next, true, s.x, s.y, 0);
        o = { n: b.next++, p: toSend(s.x, s.y, 0, width, height), from: now, sent: 0, over: false };
        b.strokes.push(s);
        b.out.push(o);
      }
      add(s, e.x, e.y);
      o.p.push(...toSend(e.x, e.y, now - o.from, width, height));
    },
    onFinalize: () => {
      'worklet';
      const b = board.get();
      const s = current(b);
      if (s) finish(s);
      for (const o of b.out) o.over = true;
    },
  });

  /** The same shape on any screen: in the middle, as big as fits. */
  const receive = useCallback(
    (ink: Ink, again = false, mine = false) => {
      scheduleOnUI(() => {
        'worklet';
        const k = Math.min(width, height / ink.a);
        const points: number[] = [];
        for (let i = 0; i + 2 < ink.p.length; i += 3) {
          points.push(
            width / 2 + (ink.p[i]! / UNIT) * k,
            height / 2 + (ink.p[i + 1]! / UNIT) * k,
            again ? ink.p[i + 2]! / FAST : ink.p[i + 2]!,
          );
        }
        const b = board.get();
        // Back after a short break: what's still on your screen doesn't need to come again.
        if (b.kept.some((k) => k.mine === mine && k.n === ink.n)) return;
        let s = b.strokes.find((k) => k.mine === mine && k.n === ink.n);
        if (s && (again || s.endedAt)) return;
        if (!s) {
          if (!points.length) return;
          s = begin(ink.n, mine, points[0]!, points[1]!, points[2]!);
          s.again = again;
          points.splice(0, 3);
          b.strokes.push(s);
        }
        s.queue.push(...points);
        if (ink.end) s.over = true;
      });
    },
    [board, width, height],
  );

  /** Your partner stopped drawing or left: what they have drawn still plays to its end. */
  const endTheirs = useCallback(() => {
    scheduleOnUI(() => {
      'worklet';
      for (const s of board.get().strokes) if (!s.mine) s.over = true;
    });
  }, [board]);

  /** From now on finished lines stay, or all of them go. */
  const setKeep = useCallback(
    (keep: boolean) => {
      scheduleOnUI(() => {
        'worklet';
        const b = board.get();
        b.keep = keep;
        if (keep) return;
        if (b.still) b.leaving = { image: b.still, at: Date.now() };
        b.still = null;
        b.sheet = null;
        b.kept = [];
      });
    },
    [board],
  );

  const picture = useDerivedValue(() => {
    tick.get();
    const { strokes, still, leaving } = board.get();
    const now = Date.now();
    return createPicture((canvas) => {
      'worklet';
      const whole = Skia.XYWHRect(0, 0, width, height);
      for (const image of [still, leaving?.image]) {
        if (!image) continue;
        const sheet = Skia.Paint();
        if (image !== still && leaving) sheet.setAlphaf(Math.max(0, 1 - (now - leaving.at) / FADE_MS));
        canvas.drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()), whole, sheet);
      }
      if (!strokes.length) return;
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setColor(Skia.Color('#FFFFFF'));
      for (const s of strokes) {
        paint.setAlphaf(s.endedAt ? Math.max(0, Math.min(1, (GONE_MS - (now - s.endedAt)) / FADE_MS)) : 1);
        drawRibbon(canvas, paint, [...s.body.baked, s.end ?? lastBit(s)]);
      }
    });
  });

  return { pan, picture, receive, endTheirs, setKeep };
}

const toSend = (x: number, y: number, t: number, width: number, height: number) => {
  'worklet';
  return [Math.round(((x - width / 2) / width) * UNIT), Math.round(((y - height / 2) / width) * UNIT), t];
};

/** Put it over the screen: while you draw it takes the touches, otherwise they go through. */
export function LiveLines({
  pan,
  picture,
  drawing,
}: {
  pan: ReturnType<typeof usePanGesture>;
  picture: SharedValue<SkPicture>;
  drawing: boolean;
}) {
  return (
    <GestureDetector gesture={pan}>
      <View style={StyleSheet.absoluteFill} collapsable={false} pointerEvents={drawing ? 'auto' : 'none'}>
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Picture picture={picture} />
        </Canvas>
      </View>
    </GestureDetector>
  );
}
