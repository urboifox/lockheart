import type { SkImage } from '@shopify/react-native-skia';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../components/Dialog';
import { DrawingCanvas } from '../components/DrawingCanvas';
import { Icon } from '../components/Icon';
import { IconButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { BACKGROUNDS, exportDrawingFile, loadSkImage, PALETTE, SIZES, type Stroke } from '../lib/drawing';
import { pickPhoto } from '../lib/photo';
import { colors, radius, shadow } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';

export default function Draw() {
  const params = useLocalSearchParams<{ photo?: string }>();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const { couple } = useCouple();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState(SIZES[1]!);
  const [erase, setErase] = useState(false);
  const [background, setBackground] = useState(BACKGROUNDS[0]!);
  const [paletteMode, setPaletteMode] = useState<'ink' | 'paper'>('ink');
  const [photoUri, setPhotoUri] = useState<string | null>(params.photo ?? null);
  const [photo, setPhoto] = useState<SkImage | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!photoUri) {
      setPhoto(null);
      return;
    }
    let cancelled = false;
    setPhotoLoading(true);
    loadSkImage(photoUri)
      .then((img) => {
        if (cancelled) return;
        if (!img) toast('Couldn’t open that photo');
        setPhoto(img);
      })
      .catch(() => toast('Couldn’t open that photo'))
      .finally(() => !cancelled && setPhotoLoading(false));
    return () => {
      cancelled = true;
    };
  }, [photoUri]);

  const choosePhoto = async () => {
    const choice = await dialog.choose<'camera' | 'library' | 'remove'>(photo ? 'Background photo' : 'Draw on a photo', [
      { label: 'Choose from gallery', value: 'library', icon: 'images-outline' },
      { label: 'Take a photo', value: 'camera', icon: 'camera-outline' },
      ...(photo ? [{ label: 'Remove photo', value: 'remove' as const, icon: 'close-circle-outline' as const, destructive: true }] : []),
    ]);
    if (!choice) return;
    if (choice === 'remove') return setPhotoUri(null);
    const uri = await pickPhoto(choice);
    if (uri) setPhotoUri(uri);
  };

  const clear = async () => {
    if (!strokes.length) return;
    if (await dialog.confirm({ title: 'Clear the drawing?', confirmLabel: 'Clear', destructive: true })) setStrokes([]);
  };

  const close = async () => {
    if (!strokes.length && !photo) return router.back();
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
        photo,
        background,
      });
      try {
        await api.uploadDrawing(file, { width, height, hasPhoto: !!photo });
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

  const hasContent = strokes.some((s) => !s.erase) || !!photo || background !== BACKGROUNDS[0];

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <DrawingCanvas
        strokes={strokes}
        onStrokeEnd={(s) => setStrokes((prev) => [...prev, s])}
        color={color}
        width={erase ? size * 2 : size}
        erase={erase}
        photo={photo}
        background={background}
        onSize={setCanvasSize}
      />

      {photoLoading && (
        <Animated.View entering={FadeIn} style={[StyleSheet.absoluteFill, s.center]} pointerEvents="none">
          <ActivityIndicator color={colors.rose} size="large" />
        </Animated.View>
      )}

      {/* Top bar */}
      <Animated.View entering={FadeInDown.duration(350)} style={[s.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <IconButton icon="close" label="Close" onPress={close} tone="glass" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <IconButton icon={photo ? 'image' : 'image-outline'} label="Photo" onPress={choosePhoto} tone="glass" />
          <IconButton icon="arrow-undo" label="Undo" onPress={() => setStrokes((p) => p.slice(0, -1))} disabled={!strokes.length} tone="glass" />
          <IconButton icon="trash-outline" label="Clear" onPress={clear} disabled={!strokes.length} tone="glass" />
        </View>
      </Animated.View>

      {/* Bottom toolbar */}
      <Animated.View entering={FadeInUp.duration(400)} style={[s.bottom, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.tabs}>
          {(
            [
              ['ink', 'Ink', 'brush-outline'],
              ['paper', photo ? 'Background (under the photo)' : 'Background', 'color-fill-outline'],
            ] as const
          ).map(([mode, label, icon]) => (
            <Pressable key={mode} onPress={() => setPaletteMode(mode)} style={[s.tab, paletteMode === mode && s.tabActive]}>
              <Icon name={icon} size={16} color={paletteMode === mode ? colors.roseDark : colors.muted} />
              <Text style={[s.tabText, paletteMode === mode && { color: colors.roseDark }]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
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
                  setErase(false);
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
              <Pressable key={w} onPress={() => setSize(w)} style={[s.sizeBtn, size === w && s.sizeActive]} accessibilityLabel={`Brush size ${w}`}>
                <View style={{ width: w, height: w, borderRadius: w, backgroundColor: erase ? colors.muted : color === '#FFFFFF' ? colors.line : color }} />
              </Pressable>
            ))}
            <Pressable onPress={() => setErase((e) => !e)} style={[s.sizeBtn, erase && s.sizeActive]} accessibilityLabel="Eraser">
              <Icon name="eraser" size={22} color={erase ? colors.roseDark : colors.ink} />
            </Pressable>
          </View>
          <Pressable
            onPress={send}
            disabled={!hasContent || sending}
            style={({ pressed }) => [s.send, shadow.float, (!hasContent || sending) && { opacity: 0.5 }, { transform: [{ scale: pressed ? 0.95 : 1 }] }]}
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
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 14,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    ...shadow.float,
  },
  tabs: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: radius.pill, flexShrink: 1 },
  tabActive: { backgroundColor: colors.blush },
  tabText: { fontSize: 13, fontWeight: '700', color: colors.muted, flexShrink: 1 },
  palette: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  swatchRing: { width: 38, height: 38, borderRadius: 19, borderWidth: 2.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: '#0001' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizes: { flexDirection: 'row', gap: 4 },
  sizeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sizeActive: { backgroundColor: colors.blush },
  send: { backgroundColor: colors.rose, borderRadius: radius.pill, paddingHorizontal: 22, height: 50, justifyContent: 'center', minWidth: 112, alignItems: 'center' },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 17 },
});
