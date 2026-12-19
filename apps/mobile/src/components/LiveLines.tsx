import { BlurMask, Canvas, Group, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { makeMutable, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

/** A line is gone this long after the finger lifted; the last second it fades. */
const GONE_MS = 5000;
const FADE_MS = 1000;
/** A very long line goes on as a new one, so its start can fade too. */
const MAX_POINTS = 700;

type Line = { key: number; mine: boolean; path: SharedValue<SkPath>; seen: SharedValue<number> };
/** `d`: the smooth part so far, up to halfway the last two points. */
type Pen = { line: Line; d: string; x: number; y: number; points: number };

const toPath = (d: string) => Skia.Path.MakeFromSVGString(d) ?? Skia.Path.Make();
const n = (v: number) => v.toFixed(1);

/** The lines of both of you. `to` starts or continues one, `lift` ends it. */
export function useLines() {
  const [lines, setLines] = useState<Line[]>([]);
  const pens = useRef<{ mine: Pen | null; theirs: Pen | null }>({ mine: null, theirs: null });
  const key = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  const lift = useCallback((who: 'mine' | 'theirs') => {
    const pen = pens.current[who];
    if (!pen) return;
    pens.current[who] = null;
    pen.line.seen.set(withDelay(GONE_MS - FADE_MS, withTiming(0, { duration: FADE_MS })));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setLines((all) => all.filter((l) => l !== pen.line));
    }, GONE_MS + 100);
    timers.current.add(timer);
  }, []);

  const to = useCallback(
    (who: 'mine' | 'theirs', x: number, y: number) => {
      let pen = pens.current[who];
      const from = pen && pen.points >= MAX_POINTS ? pen : null;
      if (from) lift(who);
      if (!pen || from) {
        const d = `M${n(from?.x ?? x)} ${n(from?.y ?? y)}`;
        const line: Line = {
          key: key.current++,
          mine: who === 'mine',
          path: makeMutable(toPath(`${d}L${n(x + 0.1)} ${n(y)}`)),
          seen: makeMutable(1),
        };
        pen = { line, d, x, y, points: 1 };
        pens.current[who] = pen;
        setLines((all) => [...all, line]);
        return;
      }
      if (Math.hypot(x - pen.x, y - pen.y) < 1.5) return;
      pen.d += `Q${n(pen.x)} ${n(pen.y)} ${n((pen.x + x) / 2)} ${n((pen.y + y) / 2)}`;
      pen.x = x;
      pen.y = y;
      pen.points++;
      pen.line.path.set(toPath(`${pen.d}L${n(x)} ${n(y)}`));
    },
    [lift],
  );
  return { lines, to, lift };
}

/** Glowing pink lines: a wide soft glow, the color, and a bright middle. Yours are a slightly cooler pink, like your fingerprint. */
export function LiveLines({ lines }: { lines: Line[] }) {
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      {lines.map(({ key, mine, path, seen }) => {
        const stroke = { path, style: 'stroke', strokeCap: 'round', strokeJoin: 'round' } as const;
        return (
          <Group key={key} opacity={seen}>
            <Path {...stroke} strokeWidth={22} color={mine ? 'rgba(238,80,150,0.55)' : 'rgba(240,70,115,0.55)'}>
              <BlurMask blur={13} style="normal" />
            </Path>
            <Path {...stroke} strokeWidth={9} color={mine ? '#F468A6' : '#F55A83'} />
            <Path {...stroke} strokeWidth={3.4} color="#FFF3F7">
              <BlurMask blur={1} style="normal" />
            </Path>
          </Group>
        );
      })}
    </Canvas>
  );
}
