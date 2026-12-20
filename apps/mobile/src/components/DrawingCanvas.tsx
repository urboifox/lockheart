import { BlurMask, Canvas, Group, Image, Path, Rect, Text } from '@shopify/react-native-skia';
import { useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import { HeartTrail, heartSizeFor, shapePath, type ShapeKind } from '../lib/brushes';
import {
  glowParts,
  layerAt,
  MAX_PHOTO_SCALE,
  MIN_PHOTO_SCALE,
  pointsToPath,
  TEXT_SIZE,
  textFont,
  textOutline,
  type Layer,
  type Point,
  type Stroke,
} from '../lib/drawing';
import { colors } from '../lib/theme';

export type CanvasMode = 'draw' | 'arrange';
export type Tool = 'pen' | 'glow' | 'hearts' | 'shape' | 'eraser';

type Props = {
  mode: CanvasMode;
  /** False while picking a background: touches don't draw. */
  canDraw: boolean;
  tool: Tool;
  shape: ShapeKind;
  strokes: Stroke[];
  onStrokeEnd: (stroke: Stroke) => void;
  color: string;
  /** Brush size (the eraser uses double). */
  size: number;
  background: string;
  layers: Layer[];
  /** A layer that stays where it is: the photo you're drawing on. */
  fixedId?: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Called once per gesture, right before its first change (so the whole gesture is one undo step). */
  onMoveStart: () => void;
  onLayersChange: (update: (prev: Layer[]) => Layer[]) => void;
  onSize: (size: { width: number; height: number }) => void;
};

/** Finger wobble below this (px) is a tap that picks a layer, not a move. */
const MOVE_SLOP = 4;

const clampScale = (s: number) => Math.min(MAX_PHOTO_SCALE, Math.max(MIN_PHOTO_SCALE, s));

/** One stroke as Skia elements, matching the PNG export in lib/drawing. */
function StrokeView({ s }: { s: Stroke }) {
  if (s.erase) {
    return <Path path={s.d} style="stroke" strokeWidth={s.width} strokeCap="round" strokeJoin="round" color="#000000" blendMode="clear" />;
  }
  if (s.style === 'fill') return <Path path={s.d} color={s.color} />;
  if (s.style === 'glow') {
    const { halo, core } = glowParts(s.color, s.width);
    return (
      <Group>
        <Path
          path={s.d}
          style="stroke"
          strokeWidth={halo.width}
          strokeCap="round"
          strokeJoin="round"
          color={halo.color}
          opacity={halo.opacity}
        >
          <BlurMask blur={halo.blur} style="normal" respectCTM />
        </Path>
        <Path path={s.d} style="stroke" strokeWidth={core.width} strokeCap="round" strokeJoin="round" color={core.color} />
      </Group>
    );
  }
  return <Path path={s.d} style="stroke" strokeWidth={s.width} strokeCap="round" strokeJoin="round" color={s.color} />;
}

/**
 * Full-size Skia canvas, bottom to top: background color, photos, ink, text.
 * Ink is on its own layer so the eraser only removes ink.
 * In "draw" mode one finger draws with the current tool; in "arrange" mode you drag, pinch and
 * twist photos and text.
 */
export function DrawingCanvas(props: Props) {
  const { mode, canDraw, tool, shape, strokes, onStrokeEnd, color, size, background, layers, fixedId, selectedId } = props;
  const { onSelect, onMoveStart, onLayersChange, onSize } = props;
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState<Stroke | null>(null);
  const points = useRef<Point[]>([]);
  const trail = useRef<HeartTrail | null>(null);
  // Which layer the current arrange gesture moves, plus the last pinch/rotation values seen.
  const active = useRef<string | null>(null);
  const moved = useRef(false);
  const lastPan = useRef({ x: 0, y: 0 });
  const lastScale = useRef(1);
  const lastRotation = useRef(0);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setCanvas({ width: w, height: h });
    onSize({ width: w, height: h });
  };

  const update = (id: string | null, fn: (l: Layer) => Layer) => {
    if (!id) return;
    if (!moved.current) {
      moved.current = true;
      onMoveStart();
    }
    onLayersChange((prev) => prev.map((l) => (l.id === id ? fn(l) : l)));
  };

  /** The stroke being drawn, from the points so far. */
  const build = (): Stroke | null => {
    const pts = points.current;
    if (!pts.length) return null;
    switch (tool) {
      case 'hearts':
        return trail.current?.d ? { color, width: size, erase: false, style: 'fill', d: trail.current.d } : null;
      case 'shape':
        return { color, width: size, erase: false, d: shapePath(shape, pts[0]!, pts[pts.length - 1]!) };
      case 'glow':
        return { color, width: size, erase: false, style: 'glow', d: pointsToPath(pts) };
      case 'eraser':
        return { color, width: size * 2, erase: true, d: pointsToPath(pts) };
      default:
        return { color, width: size, erase: false, d: pointsToPath(pts) };
    }
  };

  // ---- Drawing: coordinates come from the gesture system relative to this canvas, so they never jump.
  const drawPan = usePanGesture({
    enabled: mode === 'draw' && canDraw,
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      points.current = [{ x: e.x, y: e.y }];
      trail.current = tool === 'hearts' ? new HeartTrail(heartSizeFor(size)) : null;
      trail.current?.add({ x: e.x, y: e.y });
      setCurrent(tool === 'shape' ? null : build());
    },
    onUpdate: (e) => {
      const last = points.current[points.current.length - 1];
      if (last && Math.abs(last.x - e.x) < 1.5 && Math.abs(last.y - e.y) < 1.5) return;
      const p = { x: e.x, y: e.y };
      if (tool === 'shape') points.current = [points.current[0]!, p];
      else points.current.push(p);
      // Hearts only redraw when a new heart was dropped.
      if (tool === 'hearts' && !trail.current?.add(p)) return;
      setCurrent(build());
    },
    onFinalize: () => {
      // A tap with the shape tool isn't a shape.
      const s = tool === 'shape' && points.current.length < 2 ? null : build();
      if (s) onStrokeEnd(s);
      points.current = [];
      trail.current = null;
      setCurrent(null);
    },
  });

  // ---- Arranging: touch a photo or text to pick it, drag to move, pinch to resize, twist to rotate.
  const movePan = usePanGesture({
    enabled: mode === 'arrange',
    runOnJS: true,
    minDistance: 0,
    onBegin: (e) => {
      const hit = layerAt(
        layers.filter((l) => l.id !== fixedId),
        e.x,
        e.y,
      );
      active.current = hit?.id ?? selectedId;
      if (hit) onSelect(hit.id);
      else if (!selectedId) onSelect(null);
      moved.current = false;
      lastPan.current = { x: 0, y: 0 };
    },
    onUpdate: (e) => {
      if (!moved.current && Math.hypot(e.translationX, e.translationY) < MOVE_SLOP) return;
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

  const selected = mode === 'arrange' ? layers.find((l) => l.id === selectedId) : undefined;
  const font = textFont();
  const transform = (l: Layer) => [{ translateX: l.cx }, { translateY: l.cy }, { rotate: l.rotation }, { scale: l.scale }];

  return (
    <GestureDetector gesture={gesture}>
      <View style={StyleSheet.absoluteFill} onLayout={onLayout} collapsable={false}>
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Rect x={0} y={0} width={canvas.width} height={canvas.height} color={background} />
          {layers.map((l) =>
            l.kind === 'photo' ? (
              <Group key={l.id} transform={transform(l)}>
                <Image image={l.image} x={-l.w / 2} y={-l.h / 2} width={l.w} height={l.h} fit="fill" />
              </Group>
            ) : null,
          )}
          <Group layer>
            {strokes.map((s, i) => (
              <StrokeView key={i} s={s} />
            ))}
            {current ? <StrokeView s={current} /> : null}
          </Group>
          {layers.map((l) =>
            l.kind === 'text' ? (
              <Group key={l.id} transform={transform(l)}>
                {l.border ? (
                  <Text
                    text={l.text}
                    font={font}
                    x={-l.w / 2 + TEXT_SIZE * 0.2}
                    y={TEXT_SIZE * 0.36}
                    color={textOutline(l.color)}
                    opacity={0.9}
                    style="stroke"
                    strokeWidth={TEXT_SIZE * 0.14}
                    strokeJoin="round"
                  />
                ) : null}
                <Text text={l.text} font={font} x={-l.w / 2 + TEXT_SIZE * 0.2} y={TEXT_SIZE * 0.36} color={l.color} />
              </Group>
            ) : null,
          )}
          {/* Outline of the layer being arranged (on screen only, never in the sent image). */}
          {selected ? (
            <Group transform={transform(selected)}>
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
