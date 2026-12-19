import { BOARD_CARD, type Moment } from '@lockheart/shared';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Vibration, View } from 'react-native';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withDecay, withTiming } from 'react-native-reanimated';
import { colors } from '../lib/theme';
import { BoardCard, type Drag } from './BoardCard';

const MAX_SCALE = 2.4;
const glide = { duration: 520, easing: Easing.inOut(Easing.cubic) };

/**
 * An endless dotted board: the dots are computed per pixel from the camera, so there's no edge and
 * no image to run out of. Zoomed out, every other dot fades away so it never turns into noise.
 */
const DOTS = Skia.RuntimeEffect.Make(`
uniform float2 cam;
uniform float zoom;
half4 main(float2 p) {
  float level = log2(max(20.0 / (26.0 * zoom), 0.0001));
  float step0 = 26.0 * zoom * exp2(max(ceil(level), 0.0));
  float2 cell = mod(p - cam + step0 * 0.5, step0) - step0 * 0.5;
  float dot = 1.0 - smoothstep(1.1, 2.0, length(cell));
  half3 paper = half3(1.0, 0.969, 0.973);
  half3 ink = half3(0.949, 0.780, 0.820);
  return half4(mix(paper, ink, dot), 1.0);
}`)!;

type Props = {
  moments: Moment[];
  headers: Record<string, string>;
  size: { width: number; height: number };
  /** Room kept free for the header and the tab bar when everything is fitted on screen. */
  inset: { top: number; bottom: number };
  /** Changes to fit everything on screen again. */
  fitKey: number;
  /** Card to glide to. */
  focusId: string | null;
  onOpen: (m: Moment) => void;
  onMove: (m: Moment, position: { x: number; y: number }) => void;
};

function cameraFor(moments: Moment[], size: Props['size'], inset: Props['inset']) {
  const xs = moments.map((m) => m.x);
  const ys = moments.map((m) => m.y);
  const left = Math.min(...xs) - BOARD_CARD.width / 2;
  const right = Math.max(...xs) + BOARD_CARD.width / 2;
  const top = Math.min(...ys) - BOARD_CARD.height / 2;
  const bottom = Math.max(...ys) + BOARD_CARD.height / 2;
  const room = { width: size.width - 48, height: size.height - inset.top - inset.bottom - 48 };
  const scale = Math.min(1.25, room.width / (right - left), room.height / (bottom - top));
  return {
    scale,
    x: size.width / 2 - ((left + right) / 2) * scale,
    y: inset.top + 24 + room.height / 2 - ((top + bottom) / 2) * scale,
  };
}

/** The board itself: drag to look around, pinch to zoom, tap a photo to open it, hold it to move it. */
export function Whiteboard({ moments, headers, size, inset, fitKey, focusId, onOpen, onMove }: Props) {
  const start = useState(() => cameraFor(moments, size, inset))[0];
  const x = useSharedValue(start.x);
  const y = useSharedValue(start.y);
  const scale = useSharedValue(start.scale);
  const minScale = useSharedValue(start.scale * 0.5);
  const dragId = useSharedValue('');
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const drag = useState<Drag>(() => ({ id: dragId, x: dragX, y: dragY }))[0];
  const knownIds = useState(() => new Set(moments.map((m) => m.id)))[0];

  const flyTo = (to: { x: number; y: number; scale: number }) => {
    x.set(withTiming(to.x, glide));
    y.set(withTiming(to.y, glide));
    scale.set(withTiming(to.scale, glide));
  };

  useEffect(() => {
    minScale.set(Math.min(0.5, cameraFor(moments, size, inset).scale * 0.5));
  }, [moments, size, inset, minScale]);

  const fitted = useRef(fitKey);
  useEffect(() => {
    if (fitted.current === fitKey) return;
    fitted.current = fitKey;
    flyTo(cameraFor(moments, size, inset));
  });

  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || focused.current === focusId) return;
    const m = moments.find((c) => c.id === focusId);
    if (!m) return;
    focused.current = focusId;
    flyTo({ scale: 1.25, x: size.width / 2 - m.x * 1.25, y: (size.height + inset.top - inset.bottom) / 2 - m.y * 1.25 });
  });

  /** The topmost card under a point on screen. Cards are drawn in order, so the last match wins. */
  const cardAt = (sx: number, sy: number): Moment | null => {
    const bx = (sx - x.get()) / scale.get();
    const by = (sy - y.get()) / scale.get();
    for (let i = moments.length - 1; i >= 0; i--) {
      const m = moments[i]!;
      const a = (-m.tilt * Math.PI) / 180;
      const dx = bx - m.x;
      const dy = by - m.y;
      const rx = dx * Math.cos(a) - dy * Math.sin(a);
      const ry = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(rx) <= BOARD_CARD.width / 2 && Math.abs(ry) <= BOARD_CARD.height / 2) return m;
    }
    return null;
  };

  const tap = useTapGesture({
    runOnJS: true,
    maxDuration: 260,
    onActivate: (e) => {
      const m = cardAt(e.x, e.y);
      if (m) onOpen(m);
    },
  });

  // Holding a card picks it up.
  const held = useRef<Moment | null>(null);
  const move = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 260,
    maxPointers: 1,
    onActivate: (e) => {
      const m = cardAt(e.x, e.y);
      held.current = m;
      if (!m) return;
      Vibration.vibrate(15);
      dragX.set(0);
      dragY.set(0);
      dragId.set(m.id);
    },
    onUpdate: (e) => {
      if (held.current) {
        dragX.set(e.translationX / scale.get());
        dragY.set(e.translationY / scale.get());
      } else {
        // Held an empty spot: look around instead.
        x.set(x.get() + e.changeX);
        y.set(y.get() + e.changeY);
      }
    },
    onDeactivate: (e) => {
      const m = held.current;
      held.current = null;
      if (!m) return;
      const to = { x: Math.round(m.x + e.translationX / scale.get()), y: Math.round(m.y + e.translationY / scale.get()) };
      if (to.x === m.x && to.y === m.y) dragId.set('');
      else onMove(m, to);
    },
  });

  const pan = usePanGesture({
    averageTouches: true,
    minDistance: 6,
    onBegin: () => {
      'worklet';
      cancelAnimation(x);
      cancelAnimation(y);
      cancelAnimation(scale);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(x.get() + e.changeX);
      y.set(y.get() + e.changeY);
    },
    onDeactivate: (e) => {
      'worklet';
      x.set(withDecay({ velocity: e.velocityX, deceleration: 0.995 }));
      y.set(withDecay({ velocity: e.velocityY, deceleration: 0.995 }));
    },
  });

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      const next = Math.min(MAX_SCALE, Math.max(minScale.get(), scale.get() * e.scaleChange));
      const k = next / scale.get();
      // Keep whatever is between the fingers between the fingers.
      x.set(e.focalX - (e.focalX - x.get()) * k);
      y.set(e.focalY - (e.focalY - y.get()) * k);
      scale.set(next);
    },
  });
  const gesture = useSimultaneousGestures(pinch, useExclusiveGestures(move, pan, tap));

  const boardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));
  const uniforms = useDerivedValue(() => ({ cam: [x.get(), y.get()], zoom: scale.get() }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.cream, overflow: 'hidden' }]} collapsable={false}>
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Fill>
            <Shader source={DOTS} uniforms={uniforms} />
          </Fill>
        </Canvas>
        <Animated.View style={[s.origin, boardStyle]} pointerEvents="none">
          {moments.map((m) => (
            <BoardCard key={m.id} moment={m} headers={headers} drag={drag} isNew={!knownIds.has(m.id)} />
          ))}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  /** A point: cards hang around it, so the board scales from its middle. */
  origin: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
});
