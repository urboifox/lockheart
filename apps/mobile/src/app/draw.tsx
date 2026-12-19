import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../components/Dialog';
import { DrawingCanvas, type CanvasMode, type Tool } from '../components/DrawingCanvas';
import { Icon, type IconName } from '../components/Icon';
import { IconButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { SHAPES, type ShapeKind } from '../lib/brushes';
import {
  BACKGROUNDS,
  exportDrawingFile,
  loadSkImage,
  MAX_PHOTOS,
  MAX_TEXT_LENGTH,
  MAX_TEXTS,
  newPhotoLayer,
  newTextLayer,
  PALETTE,
  retext,
  SIZES,
  type Layer,
  type Stroke,
} from '../lib/drawing';
import { pickPhoto } from '../lib/photo';
import { colors, radius, shadow } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';

const TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'pen', icon: 'brush-outline', label: 'Pen' },
  { tool: 'glow', icon: 'sparkles-outline', label: 'Glow brush' },
  { tool: 'hearts', icon: 'heart-outline', label: 'Heart brush' },
  { tool: 'shape', icon: 'shapes-outline', label: 'Shapes' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
];

const SHAPE_ICONS: Record<ShapeKind, IconName> = {
  heart: 'heart-outline',
  circle: 'ellipse-outline',
  star: 'star-outline',
  line: 'remove-outline',
};

export default function Draw() {
  const params = useLocalSearchParams<{ photo?: string }>();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const { couple } = useCouple();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redo, setRedo] = useState<Stroke[]>([]);
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState(SIZES[1]!);
  const [tool, setTool] = useState<Tool>('pen');
  const [shape, setShape] = useState<ShapeKind>('heart');
  const [background, setBackground] = useState(BACKGROUNDS[0]!);
  const [paletteMode, setPaletteMode] = useState<'ink' | 'paper'>('ink');
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<CanvasMode>('draw');
  const [uiHidden, setUiHidden] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [sending, setSending] = useState(false);
  /** Text being typed: a new one (id null) or an existing layer being edited. */
  const [editing, setEditing] = useState<{ id: string | null; value: string } | null>(null);

  const photos = layers.filter((l) => l.kind === 'photo');
  const texts = layers.filter((l) => l.kind === 'text');
  const hasPhoto = photos.length > 0;
  const selected = layers.find((l) => l.id === selectedId);
  const erase = tool === 'eraser';

  /** Adds a photo as a new layer on top of the other photos, then switches to arranging it. */
  const addPhoto = async (uri: string) => {
    if (!canvasSize.width) return;
    setPhotoLoading(true);
    try {
      const img = await loadSkImage(uri);
      if (!img) return toast('Couldn’t open that photo');
      const layer = newPhotoLayer(img, canvasSize, photos.length);
      setLayers((prev) => [...prev, layer]);
      setSelectedId(layer.id);
      setMode('arrange');
    } catch {
      toast('Couldn’t open that photo');
    } finally {
      setPhotoLoading(false);
    }
  };

  // Opened with a photo (e.g. shared into the app): add it once the canvas knows its size.
  const initialPhoto = useRef(params.photo ?? null);
  useEffect(() => {
    if (!initialPhoto.current || !canvasSize.width) return;
    const uri = initialPhoto.current;
    initialPhoto.current = null;
    void addPhoto(uri);
  });

  const choosePhoto = async () => {
    if (photos.length >= MAX_PHOTOS) return toast(`Up to ${MAX_PHOTOS} photos per drawing`);
    const choice = await dialog.choose<'camera' | 'library'>(hasPhoto ? 'Add another photo' : 'Add a photo', [
      { label: 'Choose from gallery', value: 'library', icon: 'images-outline' },
      { label: 'Take a photo', value: 'camera', icon: 'camera-outline' },
    ]);
    if (!choice) return;
    const uri = await pickPhoto(choice);
    if (uri) await addPhoto(uri);
  };

  const startText = () => {
    if (texts.length >= MAX_TEXTS) return toast(`Up to ${MAX_TEXTS} texts per drawing`);
    setEditing({ id: null, value: '' });
  };

  const finishText = () => {
    if (!editing) return;
    const value = editing.value.trim();
    if (editing.id) {
      // Editing: empty text removes it.
      const id = editing.id;
      setLayers((prev) =>
        value ? prev.map((l) => (l.id === id && l.kind === 'text' ? retext(l, value, l.color) : l)) : prev.filter((l) => l.id !== id),
      );
      if (!value) setSelectedId(null);
    } else if (value) {
      const layer = newTextLayer(value, color, canvasSize, texts.length);
      setLayers((prev) => [...prev, layer]);
      setSelectedId(layer.id);
      setMode('arrange');
    }
    setEditing(null);
  };

  const removeSelected = () => {
    setLayers((prev) => {
      const next = prev.filter((l) => l.id !== selectedId);
      if (!next.length) setMode('draw');
      return next;
    });
    setSelectedId(null);
  };

  const bringToFront = () => {
    setLayers((prev) => {
      const l = prev.find((x) => x.id === selectedId);
      return l ? [...prev.filter((x) => x.id !== selectedId), l] : prev;
    });
  };

  const finishArranging = () => {
    setMode('draw');
    setSelectedId(null);
  };

  const addStroke = (s: Stroke) => {
    setStrokes((prev) => [...prev, s]);
    setRedo([]);
  };
  const undo = () => {
    const last = strokes[strokes.length - 1];
    if (!last) return;
    setStrokes(strokes.slice(0, -1));
    setRedo((r) => [...r, last]);
  };
  const redoLast = () => {
    const next = redo[redo.length - 1];
    if (!next) return;
    setRedo(redo.slice(0, -1));
    setStrokes((p) => [...p, next]);
  };

  const clear = async () => {
    if (!strokes.length) return;
    if (await dialog.confirm({ title: 'Clear the drawing?', confirmLabel: 'Clear', destructive: true })) {
      setStrokes([]);
      setRedo([]);
    }
  };

  const close = async () => {
    if (!strokes.length && !layers.length) return router.back();
    if (await dialog.confirm({ title: 'Discard this drawing?', confirmLabel: 'Discard', destructive: true })) router.back();
  };

  const send = async () => {
    if (!canvasSize.width) return;
    setSending(true);
    try {
      const { file, width, height } = await exportDrawingFile({
        strokes,
        canvasWidth: canvasSize.width,
        canvasHeight: canvasSize.height,
        layers,
        background,
      });
      try {
        await api.uploadDrawing(file, { width, height, hasPhoto });
      } finally {
        try {
          file.delete();
        } catch {}
      }
      const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : null;
      toast(name ? `Sent to ${name}` : 'Sent');
      router.back();
    } catch (err) {
      toast(`Couldn’t send. ${errorMessage(err)}`, true);
    } finally {
      setSending(false);
    }
  };

  const pickTool = (t: Tool) => {
    setTool(t);
    setPaletteMode('ink');
  };

  const hasContent = strokes.some((s) => !s.erase) || layers.length > 0 || background !== BACKGROUNDS[0];
  const arranging = mode === 'arrange';
  const showUi = !uiHidden && !editing;
  const dotColor = erase ? colors.muted : color === '#FFFFFF' ? colors.line : color;

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <StatusBar hidden={uiHidden} />
      <DrawingCanvas
        mode={mode}
        tool={tool}
        shape={shape}
        strokes={strokes}
        onStrokeEnd={addStroke}
        color={color}
        size={size}
        background={background}
        layers={layers}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onLayersChange={setLayers}
        onSize={setCanvasSize}
      />

      {photoLoading && (
        <Animated.View entering={FadeIn} style={[StyleSheet.absoluteFill, s.center]} pointerEvents="none">
          <ActivityIndicator color={colors.rose} size="large" />
        </Animated.View>
      )}

      {/* Full screen: everything hidden except one small button to bring the controls back. */}
      {uiHidden && (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={[s.restore, { top: insets.top + 8 }]}>
          <IconButton icon="contract-outline" label="Show controls" onPress={() => setUiHidden(false)} tone="glass" />
        </Animated.View>
      )}

      {/* Top bar */}
      {showUi && (
        <Animated.View
          entering={FadeInDown.duration(300)}
          exiting={FadeOutUp.duration(180)}
          style={[s.topBar, { top: insets.top + 8 }]}
          pointerEvents="box-none"
        >
          <IconButton icon="close" label="Close" onPress={close} tone="glass" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <IconButton icon="expand-outline" label="Full screen" onPress={() => setUiHidden(true)} tone="glass" />
            <IconButton icon={hasPhoto ? 'images' : 'image-outline'} label="Add photo" onPress={choosePhoto} tone="glass" />
            <IconButton icon="text" label="Add text" onPress={startText} tone="glass" />
            {layers.length > 0 && (
              <IconButton
                icon="move-outline"
                label="Move and resize photos and text"
                onPress={() => (arranging ? finishArranging() : setMode('arrange'))}
                tone={arranging ? 'blush' : 'glass'}
              />
            )}
            <IconButton icon="trash-outline" label="Clear" onPress={clear} disabled={!strokes.length} tone="glass" />
          </View>
        </Animated.View>
      )}

      {/* Arranging photos and text: replaces the drawing tools until "Done". */}
      {showUi && arranging && (
        <Animated.View
          entering={FadeInUp.duration(260)}
          exiting={FadeOutDown.duration(160)}
          style={[s.bottom, { paddingBottom: insets.bottom + 12 }]}
        >
          <Text style={s.arrangeHint}>
            {selectedId ? 'Drag to move · pinch to resize · twist to rotate' : 'Touch a photo or text to move it'}
          </Text>
          <View style={s.row}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton icon="trash-outline" label="Remove" onPress={removeSelected} disabled={!selectedId} tone="blush" />
              <IconButton
                icon="layers-outline"
                label="Bring to front"
                onPress={bringToFront}
                disabled={!selected || layers.filter((l) => l.kind === selected.kind).length < 2}
                tone="blush"
              />
              {selected?.kind === 'text' && (
                <IconButton
                  icon="create-outline"
                  label="Edit text"
                  onPress={() => setEditing({ id: selected.id, value: selected.text })}
                  tone="blush"
                />
              )}
            </View>
            <Pressable
              onPress={finishArranging}
              style={({ pressed }) => [s.send, shadow.float, { transform: [{ scale: pressed ? 0.95 : 1 }] }]}
            >
              <View style={s.sendRow}>
                <Text style={s.sendText}>Done</Text>
                <Icon name="checkmark" size={18} color={colors.white} />
              </View>
            </Pressable>
          </View>
        </Animated.View>
      )}

      {/* Bottom toolbar */}
      {showUi && !arranging && (
        <Animated.View
          entering={FadeInUp.duration(300)}
          exiting={FadeOutDown.duration(180)}
          style={[s.bottom, { paddingBottom: insets.bottom + 12 }]}
        >
          <View style={s.tools}>
            {TOOLS.map((t) => {
              const on = paletteMode === 'ink' && tool === t.tool;
              return (
                <Pressable
                  key={t.tool}
                  onPress={() => pickTool(t.tool)}
                  accessibilityLabel={t.label}
                  style={[s.toolBtn, on && s.toolActive]}
                  hitSlop={2}
                >
                  <Icon name={t.icon} size={21} color={on ? colors.roseDark : colors.ink} />
                </Pressable>
              );
            })}
            <View style={s.toolDivider} />
            <Pressable
              onPress={() => setPaletteMode((m) => (m === 'paper' ? 'ink' : 'paper'))}
              accessibilityLabel={hasPhoto ? 'Background (under photos)' : 'Background'}
              style={[s.toolBtn, paletteMode === 'paper' && s.toolActive]}
              hitSlop={2}
            >
              <Icon name="color-fill-outline" size={21} color={paletteMode === 'paper' ? colors.roseDark : colors.ink} />
            </Pressable>
          </View>

          {paletteMode === 'ink' && tool === 'shape' && (
            <Animated.View entering={FadeIn.duration(160)} style={s.shapes}>
              {SHAPES.map((k) => (
                <Pressable
                  key={k}
                  onPress={() => setShape(k)}
                  accessibilityLabel={`${k} shape`}
                  style={[s.shapeBtn, shape === k && s.shapeActive]}
                >
                  <Icon name={SHAPE_ICONS[k]} size={18} color={shape === k ? colors.roseDark : colors.muted} />
                </Pressable>
              ))}
            </Animated.View>
          )}

          <Animated.View key={paletteMode} entering={FadeIn.duration(180)} style={s.palette}>
            {(paletteMode === 'ink' ? PALETTE : BACKGROUNDS).map((c) => {
              const active = paletteMode === 'ink' ? !erase && color === c : background === c;
              return (
                <Pressable
                  key={c}
                  accessibilityLabel={`${paletteMode === 'ink' ? 'Ink' : 'Background'} color ${c}`}
                  onPress={() => {
                    if (paletteMode === 'paper') return setBackground(c);
                    setColor(c);
                    if (erase) setTool('pen');
                  }}
                  hitSlop={4}
                  style={[s.swatchRing, active && { borderColor: c === '#FFFFFF' || c === '#FFE4EA' ? colors.roseSoft : c }]}
                >
                  <View style={[s.swatch, { backgroundColor: c }, paletteMode === 'paper' && { borderRadius: 8 }]} />
                </Pressable>
              );
            })}
          </Animated.View>

          <View style={s.row}>
            <View style={s.sizes}>
              {SIZES.map((w) => (
                <Pressable
                  key={w}
                  onPress={() => setSize(w)}
                  style={[s.sizeBtn, size === w && s.sizeActive]}
                  accessibilityLabel={`Brush size ${w}`}
                >
                  <View style={{ width: w, height: w, borderRadius: w, backgroundColor: dotColor }} />
                </Pressable>
              ))}
            </View>
            <View style={s.history}>
              <Pressable onPress={undo} disabled={!strokes.length} accessibilityLabel="Undo" style={s.histBtn} hitSlop={4}>
                <Icon name="arrow-undo" size={20} color={strokes.length ? colors.ink : colors.line} />
              </Pressable>
              <Pressable onPress={redoLast} disabled={!redo.length} accessibilityLabel="Redo" style={s.histBtn} hitSlop={4}>
                <Icon name="arrow-redo" size={20} color={redo.length ? colors.ink : colors.line} />
              </Pressable>
            </View>
            <Pressable
              onPress={send}
              disabled={!hasContent || sending}
              style={({ pressed }) => [
                s.send,
                shadow.float,
                (!hasContent || sending) && { opacity: 0.5 },
                { transform: [{ scale: pressed ? 0.95 : 1 }] },
              ]}
            >
              {sending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <View style={s.sendRow}>
                  <Text style={s.sendText}>Send</Text>
                  <Icon name="paper-plane" size={18} color={colors.white} />
                </View>
              )}
            </Pressable>
          </View>
        </Animated.View>
      )}

      {/* Typing text: a calm overlay with a big preview in the chosen color. */}
      {editing && (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={[StyleSheet.absoluteFill, s.textOverlay]}>
          <View style={[s.textBar, { top: insets.top + 8 }]}>
            <Pressable onPress={() => setEditing(null)} hitSlop={10}>
              <Text style={s.textCancel}>Cancel</Text>
            </Pressable>
            <Pressable onPress={finishText} hitSlop={10} style={s.textDone}>
              <Text style={s.textDoneText}>Done</Text>
            </Pressable>
          </View>
          <TextInput
            autoFocus
            value={editing.value}
            onChangeText={(value) => setEditing((e) => (e ? { ...e, value } : e))}
            onSubmitEditing={finishText}
            maxLength={MAX_TEXT_LENGTH}
            placeholder="Write something sweet"
            placeholderTextColor="rgba(255,255,255,0.55)"
            returnKeyType="done"
            selectionColor={colors.roseSoft}
            style={[
              s.textInput,
              {
                color: editing.id
                  ? ((layers.find((l) => l.id === editing.id) as { color?: string } | undefined)?.color ?? color)
                  : color,
              },
            ]}
          />
        </Animated.View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  restore: { position: 'absolute', right: 12, opacity: 0.85 },
  arrangeHint: { fontSize: 14, fontWeight: '600', color: colors.muted, textAlign: 'center', marginBottom: 12 },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    ...shadow.float,
  },
  tools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  toolBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  toolActive: { backgroundColor: colors.blush },
  toolDivider: { width: 1, height: 22, backgroundColor: colors.line },
  shapes: { flexDirection: 'row', gap: 8, marginBottom: 10, alignSelf: 'center' },
  shapeBtn: {
    width: 40,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
  shapeActive: { backgroundColor: colors.blush, borderColor: colors.blush },
  palette: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  swatchRing: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2.5,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: '#0001' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizes: { flexDirection: 'row', gap: 2 },
  sizeBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  sizeActive: { backgroundColor: colors.blush },
  history: { flexDirection: 'row' },
  histBtn: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  send: {
    backgroundColor: colors.rose,
    borderRadius: radius.pill,
    paddingHorizontal: 20,
    height: 50,
    justifyContent: 'center',
    minWidth: 104,
    alignItems: 'center',
  },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 17 },
  textOverlay: { backgroundColor: 'rgba(30,14,22,0.72)', justifyContent: 'center', paddingHorizontal: 24 },
  textBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  textCancel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  textDone: { backgroundColor: colors.rose, borderRadius: radius.pill, paddingHorizontal: 18, height: 38, justifyContent: 'center' },
  textDoneText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  textInput: { fontSize: 34, fontWeight: '800', textAlign: 'center', marginBottom: 120 },
});
