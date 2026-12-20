import { File as CacheFile } from 'expo-file-system';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../components/Dialog';
import { DrawingCanvas, type CanvasMode, type Tool } from '../components/DrawingCanvas';
import { Icon, type IconName } from '../components/Icon';
import { TextBorder } from '../components/OutlinedText';
import { Reveal } from '../components/Reveal';
import { TimeSheet } from '../components/TimeSheet';
import { IconButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { SHAPES, type ShapeKind } from '../lib/brushes';
import { useDrawHistory } from '../lib/draw-history';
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
  TEXT_SIZE,
  textFont,
  textOutline,
  type Layer,
  type Stroke,
} from '../lib/drawing';
import { formatOpens } from '../lib/format';
import { pickPhoto } from '../lib/photo';
import { colors, pinkCaret, radius, shadow } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { daysUntilLocal } from '../lib/widget-data';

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

/** "2026-12-24" and "19:30" on this phone's clock. */
function localMoment(day: string, time: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hour, minute);
}
const isAhead = (d: Date) => d.getTime() > Date.now();

export default function Draw() {
  const params = useLocalSearchParams<{ photo?: string }>();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const dialog = useDialog();
  const { couple } = useCouple();
  const { doc, past, future, dispatch } = useDrawHistory(BACKGROUNDS[0]!);
  const { strokes, layers, background } = doc;
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState(SIZES[1]!);
  const [tool, setTool] = useState<Tool>('pen');
  const [shape, setShape] = useState<ShapeKind>('heart');
  const [paletteMode, setPaletteMode] = useState<'ink' | 'paper'>('ink');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<CanvasMode>('draw');
  const [uiHidden, setUiHidden] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [sending, setSending] = useState(false);
  /** Last border choice, used for the next text. */
  const [textBorder, setTextBorder] = useState(true);
  /** Text being typed: a new one (id null) or an existing layer being edited. */
  const [editing, setEditing] = useState<{ id: string | null; value: string; color: string; border: boolean } | null>(null);

  const partnerName = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : null;
  const photos = layers.filter((l) => l.kind === 'photo');
  const texts = layers.filter((l) => l.kind === 'text');
  const hasPhoto = photos.length > 0;
  const selected = layers.find((l) => l.id === selectedId);
  const erase = tool === 'eraser';

  /** One undoable change to the photos and text. */
  const editLayers = (fn: (prev: Layer[]) => Layer[]) => dispatch({ type: 'edit', fn: (d) => ({ ...d, layers: fn(d.layers) }) });

  /** Adds a photo as a new layer on top of the other photos, then switches to arranging it. */
  const addPhoto = async (uri: string) => {
    if (!canvasSize.width) return;
    setPhotoLoading(true);
    try {
      const img = await loadSkImage(uri);
      if (!img) return toast('Couldn’t open that photo');
      const layer = newPhotoLayer(img, canvasSize, photos.length);
      editLayers((prev) => [...prev, layer]);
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
    setEditing({ id: null, value: '', color, border: textBorder });
  };

  const finishText = () => {
    if (!editing) return;
    const value = editing.value.trim();
    const { color: ink, border } = editing;
    if (editing.id) {
      // Editing: empty text removes it.
      const id = editing.id;
      const before = texts.find((l) => l.id === id);
      if (before && (before.text !== value || before.color !== ink || before.border !== border)) {
        editLayers((prev) =>
          value ? prev.map((l) => (l.id === id && l.kind === 'text' ? retext(l, value, ink, border) : l)) : prev.filter((l) => l.id !== id),
        );
      }
      if (!value) setSelectedId(null);
    } else if (value) {
      const layer = newTextLayer(value, ink, border, canvasSize, texts.length);
      editLayers((prev) => [...prev, layer]);
      setSelectedId(layer.id);
      setMode('arrange');
    }
    setEditing(null);
  };

  const removeSelected = () => {
    if (!selected) return;
    editLayers((prev) => prev.filter((l) => l.id !== selected.id));
    if (layers.length === 1) setMode('draw');
    setSelectedId(null);
  };

  const bringToFront = () => {
    editLayers((prev) => {
      const l = prev.find((x) => x.id === selectedId);
      return l ? [...prev.filter((x) => x.id !== selectedId), l] : prev;
    });
  };

  const finishArranging = () => {
    setMode('draw');
    setSelectedId(null);
  };

  const addStroke = (st: Stroke) => dispatch({ type: 'edit', fn: (d) => ({ ...d, strokes: [...d.strokes, st] }) });

  /** Undo or redo one step. Leaves arranging when no photo or text is left to arrange. */
  const step = (type: 'undo' | 'redo') => {
    const target = type === 'undo' ? past[past.length - 1] : future[future.length - 1];
    if (!target) return;
    dispatch({ type });
    if (!target.layers.length) finishArranging();
    else if (!target.layers.some((l) => l.id === selectedId)) setSelectedId(null);
  };

  const clear = async () => {
    if (!strokes.length) return;
    if (await dialog.confirm({ title: 'Clear the drawing?', confirmLabel: 'Clear', destructive: true })) {
      dispatch({ type: 'edit', fn: (d) => ({ ...d, strokes: [] }) });
    }
  };

  const close = async () => {
    if (sending) return;
    if (!strokes.length && !layers.length && background === BACKGROUNDS[0]) return router.back();
    if (await dialog.confirm({ title: 'Discard this drawing?', confirmLabel: 'Discard', destructive: true })) router.back();
  };

  // The phone's back button: first out of typing, then out of full screen, then the same as the X.
  const onBack = useRef(() => {});
  useEffect(() => {
    onBack.current = () => {
      if (editing) setEditing(null);
      else if (uiHidden) setUiHidden(false);
      else void close();
    };
  });
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  // With the keyboard open, Android uses the first back press to hide it and never tells us, so
  // hiding the keyboard closes the typing prompt too. (Not when it hides because you left the app.)
  const typing = editing != null;
  useEffect(() => {
    if (!typing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      timer = setTimeout(() => AppState.currentState === 'active' && setEditing(null), 120);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [typing]);

  /** Asks when it should open, then sends it with that time. Your partner sees nothing until then. */
  const openLater = async () => {
    const now = new Date();
    const midnight = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    const countdown = couple?.countdown;
    const special = countdown?.date && daysUntilLocal(countdown.date) > 1 ? countdown.date : null;
    const choice = await dialog.choose<'midnight' | 'morning' | 'special' | 'pick'>(
      'When should it open?',
      [
        { label: 'Tonight at midnight', value: 'midnight', icon: 'moon-outline' },
        { label: 'Tomorrow at 9 in the morning', value: 'morning', icon: 'sunny-outline' },
        ...(special ? [{ label: `On the day: ${countdown?.label || 'our countdown'}`, value: 'special' as const, icon: 'heart-outline' as const }] : []),
        { label: 'Pick a day and time', value: 'pick', icon: 'calendar-outline' },
      ],
      `It stays a secret until then. After that it lands on ${partnerName ?? 'your love'}’s lock screen.`,
    );
    if (!choice) return;
    if (choice === 'midnight') return send(midnight(1));
    if (choice === 'morning') return send(new Date(midnight(1).setHours(9)));
    const day = choice === 'special' ? special : await dialog.pickDate({ title: 'Which day?', value: null, minToday: true });
    if (!day) return;
    const time =
      choice === 'special' ? '00:00' : await dialog.sheet<string>(({ done }) => <TimeSheet title="What time?" value={null} done={done} />);
    if (!time) return;
    const at = localMoment(day, time);
    if (!isAhead(at)) return toast('Pick a time that’s still ahead');
    await send(at);
  };

  const send = async (openAt?: Date) => {
    if (!canvasSize.width) return;
    setSending(true);
    try {
      const picture = await exportDrawingFile({
        strokes,
        canvasWidth: canvasSize.width,
        canvasHeight: canvasSize.height,
        layers,
        background,
      });
      try {
        await api.uploadDrawing(picture, { hasPhoto, openAt });
      } finally {
        try {
          new CacheFile(picture.uri).delete();
        } catch {}
      }
      if (openAt) toast(`Saved. It opens ${formatOpens(openAt.toISOString())}`, true);
      else toast(partnerName ? `Sent to ${partnerName}` : 'Sent');
      router.back();
    } catch (err) {
      toast(`Couldn’t send. ${errorMessage(err)}`, true);
    } finally {
      setSending(false);
    }
  };

  const pickBackground = (c: string) => {
    if (c !== background) dispatch({ type: 'edit', fn: (d) => ({ ...d, background: c }) });
  };

  const pickTool = (t: Tool) => {
    setTool(t);
    setPaletteMode('ink');
  };

  const hasContent = strokes.some((s) => !s.erase) || layers.length > 0 || background !== BACKGROUNDS[0];
  const arranging = mode === 'arrange';
  const showUi = !uiHidden && !editing;
  const dotColor = erase ? colors.muted : color === '#FFFFFF' ? colors.line : color;

  // Long lines get smaller while typing, so the whole text (and its border) always fits.
  const typingWidth = editing?.value ? textFont().measureText(editing.value).width / TEXT_SIZE : 1;
  const typingSize = Math.min(34, (window.width - 72) / typingWidth);

  const history = (
    <View style={s.history}>
      <Pressable onPress={() => step('undo')} disabled={!past.length} accessibilityLabel="Undo" style={s.histBtn} hitSlop={4}>
        <Icon name="arrow-undo" size={20} color={past.length ? colors.ink : colors.line} />
      </Pressable>
      <Pressable onPress={() => step('redo')} disabled={!future.length} accessibilityLabel="Redo" style={s.histBtn} hitSlop={4}>
        <Icon name="arrow-redo" size={20} color={future.length ? colors.ink : colors.line} />
      </Pressable>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <StatusBar hidden={uiHidden} />
      <DrawingCanvas
        mode={mode}
        canDraw={paletteMode === 'ink' && !sending}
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
        onMoveStart={() => dispatch({ type: 'checkpoint' })}
        onLayersChange={(fn) => dispatch({ type: 'live', fn: (d) => ({ ...d, layers: fn(d.layers) }) })}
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
            {selected ? 'Drag to move · pinch to resize · twist to rotate' : 'Touch a photo or text to move it'}
          </Text>
          <View style={s.row}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton icon="trash-outline" label="Remove" onPress={removeSelected} disabled={!selected} tone="blush" />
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
                  onPress={() => setEditing({ id: selected.id, value: selected.text, color: selected.color, border: selected.border })}
                  tone="blush"
                />
              )}
            </View>
            {history}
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

          <Reveal open={paletteMode === 'ink' && tool === 'shape'} height={42}>
            <View style={s.shapes}>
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
            </View>
          </Reveal>

          <Animated.View key={paletteMode} entering={FadeIn.duration(180)} style={s.palette}>
            {(paletteMode === 'ink' ? PALETTE : BACKGROUNDS).map((c) => {
              const active = paletteMode === 'ink' ? !erase && color === c : background === c;
              return (
                <Pressable
                  key={c}
                  accessibilityLabel={`${paletteMode === 'ink' ? 'Ink' : 'Background'} color ${c}`}
                  onPress={() => {
                    if (paletteMode === 'paper') return pickBackground(c);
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
            {history}
            <Pressable
              onPress={() => void openLater()}
              disabled={!hasContent || sending}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Open later"
              style={({ pressed }) => [s.later, (!hasContent || sending) && { opacity: 0.5 }, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
            >
              <Icon name="time-outline" size={22} color={colors.roseDark} />
            </Pressable>
            <Pressable
              onPress={() => void send()}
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
          <View>
            {editing.border && editing.value ? (
              <TextBorder
                text={editing.value}
                color={textOutline(editing.color)}
                width={typingSize * 0.07}
                style={[s.textInput, { fontSize: typingSize }]}
              />
            ) : null}
            <TextInput
              {...pinkCaret}
              autoFocus
              value={editing.value}
              onChangeText={(value) => setEditing((e) => (e ? { ...e, value } : e))}
              onSubmitEditing={finishText}
              maxLength={MAX_TEXT_LENGTH}
              placeholder="Write something sweet"
              placeholderTextColor="rgba(255,255,255,0.55)"
              returnKeyType="done"
              style={[s.textInput, { fontSize: typingSize, color: editing.color }]}
            />
          </View>
          <View style={s.textColors}>
            {PALETTE.map((c) => (
              <Pressable
                key={c}
                accessibilityLabel={`Text color ${c}`}
                onPress={() => setEditing((e) => (e ? { ...e, color: c } : e))}
                hitSlop={4}
                style={[s.swatchRing, editing.color === c && { borderColor: colors.white }]}
              >
                <View style={[s.swatch, { backgroundColor: c }]} />
              </Pressable>
            ))}
          </View>
          <Pressable
            onPress={() => {
              setTextBorder(!editing.border);
              setEditing({ ...editing, border: !editing.border });
            }}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityState={{ checked: editing.border }}
            accessibilityLabel="Text border"
            style={({ pressed }) => [s.borderBtn, editing.border && s.borderOn, { transform: [{ scale: pressed ? 0.95 : 1 }] }]}
          >
            <View>
              {editing.border ? <TextBorder text="A" color={colors.ink} width={1.8} style={s.borderLetter} /> : null}
              <Text style={[s.borderLetter, { color: colors.white }]}>A</Text>
            </View>
            <Text style={[s.borderText, editing.border && { color: colors.ink }]}>{editing.border ? 'Border on' : 'No border'}</Text>
          </Pressable>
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
  shapes: { flexDirection: 'row', gap: 8, alignSelf: 'center' },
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
  sizes: { flexDirection: 'row' },
  sizeBtn: { width: 36, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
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
  later: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 17 },
  textOverlay: { backgroundColor: 'rgba(30,14,22,0.72)', justifyContent: 'center', paddingHorizontal: 24 },
  textBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  textCancel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  borderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 10,
    height: 46,
    paddingHorizontal: 20,
    marginTop: 16,
    marginBottom: 96,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  borderOn: { backgroundColor: colors.white, ...shadow.float },
  borderLetter: { fontSize: 22, lineHeight: 28, fontWeight: 'bold' },
  borderText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  textDone: { backgroundColor: colors.rose, borderRadius: radius.pill, paddingHorizontal: 18, height: 38, justifyContent: 'center' },
  textDoneText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  textInput: { height: 52, padding: 0, fontFamily: 'sans-serif', fontWeight: 'bold', textAlign: 'center', textAlignVertical: 'center' },
  textColors: { flexDirection: 'row', justifyContent: 'center', gap: 2, marginTop: 12 },
});
