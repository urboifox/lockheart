import type { SkImage } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useDrawHistory, type DrawState } from '../lib/draw-history';
import {
  MAX_TEXT_LENGTH,
  MAX_TEXTS,
  newPhotoLayer,
  newTextLayer,
  PALETTE,
  retext,
  sizeFor,
  type Layer,
  type PhotoLayer,
} from '../lib/drawing';
import { colors, pinkCaret, radius } from '../lib/theme';
import { DrawingCanvas, type Tool } from './DrawingCanvas';
import { Icon, type IconName } from './Icon';
import { UNSEEN, Words } from './Words';
import { Press } from './Press';

const TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'pen', icon: 'brush', label: 'Pen' },
  { tool: 'glow', icon: 'sparkles', label: 'Glow brush' },
  { tool: 'hearts', icon: 'heart', label: 'Heart brush' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
];
const WIDTH = 7;
const PHOTO = 'the-photo';

/** The photo itself as the lowest layer, filling the canvas. */
export function photoBase(image: SkImage, size: { width: number; height: number }): PhotoLayer {
  return { ...newPhotoLayer(image, size, 0), id: PHOTO, w: size.width, h: size.height };
}

type Props = {
  image: SkImage;
  /** As big as the photo is shown: what you draw is kept in these coordinates. */
  size: { width: number; height: number };
  /** What was drawn on it before. Asked once. */
  load: () => DrawState;
  onChange: (state: DrawState) => void;
  /** Height of the buttons' row. The photo is in the middle of what's left under it. */
  bar: number;
  onRotate: () => void;
  onClose: () => void;
  /** Drawing or typing: the rest of the screen makes place. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
};

/** One photo you can draw and write on. */
export function PhotoEditor({ image, size, load, onChange, bar, onRotate, onClose, busy, onBusy }: Props) {
  const [start] = useState(load);
  const window = useWindowDimensions();
  const { doc, past, future, dispatch } = useDrawHistory(start);
  useEffect(() => onChange({ doc, past, future }), [doc, past, future, onChange]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(PALETTE[0]!);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [typing, setTyping] = useState<{ id: string | null; value: string; color: string } | null>(null);
  const [base] = useState(() => photoBase(image, size));
  const drawing = busy && !typing;
  // Long lines get smaller while typing, so all of it always fits.
  const typingSize = sizeFor(typing?.value ?? '', window.width - 72, 32);
  const texts = doc.layers.filter((l) => l.kind === 'text');
  const selected = texts.find((l) => l.id === selectedId);

  const editLayers = (fn: (prev: Layer[]) => Layer[]) => dispatch({ type: 'edit', fn: (d) => ({ ...d, layers: fn(d.layers) }) });

  const finishTyping = () => {
    if (!typing) return;
    const value = typing.value.trim();
    if (typing.id) {
      const { id, color: ink } = typing;
      editLayers((prev) =>
        value ? prev.map((l) => (l.id === id && l.kind === 'text' ? retext(l, value, ink, true) : l)) : prev.filter((l) => l.id !== id),
      );
    } else if (value) {
      const layer = newTextLayer(value, typing.color, true, size, texts.length);
      editLayers((prev) => [...prev, layer]);
      setSelectedId(layer.id);
    }
    setTyping(null);
    onBusy(false);
  };

  const button = (icon: IconName, label: string, onPress: () => void, on = false) => (
    <Press
      key={label}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      ripple={on ? 'pink' : 'white'}
      style={[s.button, on && s.buttonOn]}
    >
      <Icon name={icon} size={22} color={on ? colors.roseDark : colors.white} />
    </Press>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View style={[s.photo, size, { marginLeft: -size.width / 2, marginTop: (bar - size.height) / 2 }]}>
        <DrawingCanvas
          mode={drawing ? 'draw' : 'arrange'}
          canDraw={drawing}
          tool={tool}
          shape="heart"
          strokes={doc.strokes}
          onStrokeEnd={(stroke) => dispatch({ type: 'edit', fn: (d) => ({ ...d, strokes: [...d.strokes, stroke] }) })}
          color={color}
          size={WIDTH}
          background="#1A1014"
          layers={[base, ...doc.layers]}
          fixedId={PHOTO}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onMoveStart={() => dispatch({ type: 'checkpoint' })}
          onLayersChange={(fn) => dispatch({ type: 'live', fn: (d) => ({ ...d, layers: fn([base, ...d.layers]).slice(1) }) })}
          onSize={() => {}}
        />
      </View>

      <View style={[s.bar, { height: bar }]} pointerEvents="box-none">
        {drawing ? (
          <Pressable onPress={() => onBusy(false)} style={s.done} hitSlop={8} accessibilityRole="button">
            <Text style={s.doneText}>Done</Text>
          </Pressable>
        ) : (
          button('close', 'Close', onClose)
        )}
        <View style={{ flex: 1 }} />
        {past.length ? button('arrow-undo', 'Undo', () => dispatch({ type: 'undo' })) : null}
        {drawing ? (
          TOOLS.map((t) => button(t.icon, t.label, () => setTool(t.tool), tool === t.tool))
        ) : (
          <>
            {selected
              ? button('trash-outline', 'Remove text', () => {
                  editLayers((prev) => prev.filter((l) => l.id !== selected.id));
                  setSelectedId(null);
                })
              : null}
            {selected
              ? button('create-outline', 'Edit text', () => {
                  setTyping({ id: selected.id, value: selected.text, color: selected.color });
                  onBusy(true);
                })
              : button('refresh', 'Rotate', onRotate)}
            {texts.length < MAX_TEXTS
              ? button('text', 'Add text', () => {
                  setTyping({ id: null, value: '', color: colors.white });
                  onBusy(true);
                })
              : null}
            {button('brush', 'Draw', () => {
              setSelectedId(null);
              onBusy(true);
            })}
          </>
        )}
      </View>

      {drawing && tool !== 'eraser' ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={s.palette}>
          <Palette value={color} onPick={setColor} />
        </Animated.View>
      ) : null}

      {typing ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, s.typing]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={finishTyping} accessibilityLabel="Done" />
          <View style={[s.bar, { height: bar }]} pointerEvents="box-none">
            <View style={{ flex: 1 }} />
            <Pressable onPress={finishTyping} style={s.done} hitSlop={8} accessibilityRole="button">
              <Text style={s.doneText}>Done</Text>
            </Pressable>
          </View>
          <View style={{ marginTop: bar + 40 }}>
            {typing.value ? <Words text={typing.value} color={typing.color} border size={typingSize} /> : null}
            <TextInput
              {...pinkCaret}
              autoFocus
              value={typing.value}
              onChangeText={(value) => setTyping({ ...typing, value })}
              onSubmitEditing={finishTyping}
              maxLength={MAX_TEXT_LENGTH}
              placeholder="Write something sweet"
              placeholderTextColor="rgba(255,255,255,0.55)"
              returnKeyType="done"
              style={[s.typed, { fontSize: typingSize, color: UNSEEN }]}
            />
          </View>
          <View style={{ marginTop: 14 }}>
            <Palette value={typing.color} onPick={(c) => setTyping({ ...typing, color: c })} />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

function Palette({ value, onPick }: { value: string; onPick: (color: string) => void }) {
  return (
    <View style={s.colors}>
      {PALETTE.map((c) => (
        <Pressable
          key={c}
          onPress={() => onPick(c)}
          accessibilityLabel={`Color ${c}`}
          hitSlop={4}
          style={[s.ring, value === c && { borderColor: colors.white }]}
        >
          <View style={[s.swatch, { backgroundColor: c }]} />
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  photo: { position: 'absolute', left: '50%', top: '50%', overflow: 'hidden' },
  bar: { position: 'absolute', top: 0, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  button: {
    overflow: 'hidden',
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,8,14,0.55)',
  },
  buttonOn: { backgroundColor: colors.white },
  done: { height: 40, paddingHorizontal: 18, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: colors.rose },
  doneText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  palette: { position: 'absolute', left: 14, right: 14, bottom: 34 },
  colors: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 2,
    padding: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(20,8,14,0.55)',
  },
  ring: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: { width: 25, height: 25, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  typing: { backgroundColor: 'rgba(30,14,22,0.78)', paddingHorizontal: 24 },
  typed: {
    height: 52,
    padding: 0,
    fontSize: 32,
    fontFamily: 'sans-serif',
    fontWeight: 'bold',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
});
