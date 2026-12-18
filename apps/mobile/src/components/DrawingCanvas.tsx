import { Canvas, Group, Image, Path, Rect } from '@shopify/react-native-skia';
import { useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import {
  layerAt,
  MAX_PHOTO_SCALE,
  MIN_PHOTO_SCALE,
  pointsToPath,
  type PhotoLayer,
  type Point,
  type Stroke,
} from '../lib/drawing';
import { colors } from '../lib/theme';

export type CanvasMode = 'draw' | 'arrange';

type Props = {
  mode: CanvasMode;
  strokes: Stroke[];
  onStrokeEnd: (stroke: Stroke) => void;
  color: string;
  width: number;
  erase: boolean;
  background: string;
  photos: PhotoLayer[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPhotosChange: (update: (prev: PhotoLayer[]) => PhotoLayer[]) => void;
  onSize: (size: { width: number; height: number }) => void;
};

const clampScale = (s: number) => Math.min(MAX_PHOTO_SCALE, Math.max(MIN_PHOTO_SCALE, s));

/**
 * Full-size Skia canvas, bottom to top: background color, photos (each movable/resizable), ink.
 * Ink is on its own layer so the eraser only removes ink.
 * In "draw" mode one finger draws; in "arrange" mode you drag, pinch and twist the photos.
 */
export function DrawingCanvas(props: Props) {
  const { mode, strokes, onStrokeEnd, color, width, erase, background, photos, selectedId, onSelect, onPhotosChange, onSize } = props;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState<string | null>(null);
  const points = useRef<Point[]>([]);
  // Which photo the current arrange gesture moves, plus the last pinch/rotation values seen.
  const active = useRef<string | null>(null);
  const lastPan = useRef({ x: 0, y: 0 });
  const lastScale = useRef(1);
  const lastRotation = useRef(0);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize({ width: w, height: h });
    onSize({ width: w, height: h });
  };

  const update = (id: string | null, fn: (l: PhotoLayer) => PhotoLayer) => {
    if (!id) return;
    onPhotosChange((prev) => prev.map((l) => (l.id === id ? fn(l) : l)));
  };

  // ---- Drawing: coordinates come from the gesture system relative to this canvas, so they never jump.
  const drawPan = usePanGesture({
    enabled: mode === 'draw',
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      points.current = [{ x: e.x, y: e.y }];
      setCurrent(pointsToPath(points.current));
    },
    onUpdate: (e) => {
      const last = points.current[points.current.length - 1];
      if (last && Math.abs(last.x - e.x) < 1.5 && Math.abs(last.y - e.y) < 1.5) return;
      points.current.push({ x: e.x, y: e.y });
      setCurrent(pointsToPath(points.current));
    },
    onFinalize: () => {
      if (points.current.length) onStrokeEnd({ color, width, erase, d: pointsToPath(points.current) });
      points.current = [];
      setCurrent(null);
    },
  });

  // ---- Arranging photos: touch one to pick it, drag to move, pinch to resize, twist to rotate.
  const movePan = usePanGesture({
    enabled: mode === 'arrange',
    runOnJS: true,
    minDistance: 0,
    onBegin: (e) => {
      const hit = layerAt(photos, e.x, e.y);
      active.current = hit?.id ?? selectedId;
      if (hit) onSelect(hit.id);
      else if (!selectedId) onSelect(null);
      lastPan.current = { x: 0, y: 0 };
    },
    onUpdate: (e) => {
      const dx = e.translationX - lastPan.current.x;
      const dy = e.translationY - lastPan.current.y;
      lastPan.current = { x: e.translationX, y: e.translationY };
      update(active.current, (l) => ({ ...l, cx: l.cx + dx, cy: l.cy + dy }));
    },
  });
  const pinch = usePinchGesture({
    enabled: mode === 'arrange',
    runOnJS: true,
    onBegin: () => {
      lastScale.current = 1;
    },
    onUpdate: (e) => {
      const k = e.scale / lastScale.current;
      lastScale.current = e.scale;
      update(active.current ?? selectedId, (l) => ({ ...l, scale: clampScale(l.scale * k) }));
    },
  });
  const rotate = useRotationGesture({
    enabled: mode === 'arrange',
    runOnJS: true,
    onBegin: () => {
      lastRotation.current = 0;
    },
    onUpdate: (e) => {
      const d = e.rotation - lastRotation.current;
      lastRotation.current = e.rotation;
      update(active.current ?? selectedId, (l) => ({ ...l, rotation: l.rotation + d }));
    },
  });
  const gesture = useSimultaneousGestures(drawPan, movePan, pinch, rotate);

  const selected = mode === 'arrange' ? photos.find((l) => l.id === selectedId) : undefined;

  return (
    <GestureDetector gesture={gesture}>
      <View style={StyleSheet.absoluteFill} onLayout={onLayout} collapsable={false}>
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Rect x={0} y={0} width={size.width} height={size.height} color={background} />
          {photos.map((l) => (
            <Group key={l.id} transform={[{ translateX: l.cx }, { translateY: l.cy }, { rotate: l.rotation }, { scale: l.scale }]}>
              <Image image={l.image} x={-l.w / 2} y={-l.h / 2} width={l.w} height={l.h} fit="fill" />
            </Group>
          ))}
          <Group layer>
            {strokes.map((s, i) => (
              <Path
                key={i}
                path={s.d}
                style="stroke"
                strokeWidth={s.width}
                strokeCap="round"
                strokeJoin="round"
                color={s.erase ? '#000000' : s.color}
                blendMode={s.erase ? 'clear' : 'srcOver'}
              />
            ))}
            {current ? (
              <Path
                path={current}
                style="stroke"
                strokeWidth={width}
                strokeCap="round"
                strokeJoin="round"
                color={erase ? '#000000' : color}
                blendMode={erase ? 'clear' : 'srcOver'}
              />
            ) : null}
          </Group>
          {/* Outline of the photo being arranged (on screen only, never in the sent image). */}
          {selected ? (
            <Group
              transform={[{ translateX: selected.cx }, { translateY: selected.cy }, { rotate: selected.rotation }, { scale: selected.scale }]}
            >
              <Rect
                x={-selected.w / 2}
                y={-selected.h / 2}
                width={selected.w}
                height={selected.h}
                style="stroke"
                strokeWidth={2.5 / selected.scale}
                color={colors.rose}
              />
            </Group>
          ) : null}
        </Canvas>
      </View>
    </GestureDetector>
  );
}
