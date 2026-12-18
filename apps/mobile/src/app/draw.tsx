import type { SkImage } from '@shopify/react-native-skia';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DrawingCanvas } from '../components/DrawingCanvas';
import { api, errorMessage } from '../lib/api';
import { exportDrawingFile, loadSkImage, PALETTE, SIZES, type Stroke } from '../lib/drawing';
import { colors, radius } from '../lib/theme';

export default function Draw() {
  const { photo: photoUri } = useLocalSearchParams<{ photo?: string }>();
  const insets = useSafeAreaInsets();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState(SIZES[1]!);
  const [erase, setErase] = useState(false);
  const [photo, setPhoto] = useState<SkImage | null>(null);
  const [photoLoading, setPhotoLoading] = useState(!!photoUri);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!photoUri) return;
    loadSkImage(photoUri)
      .then((img) => {
        if (!img) Alert.alert("Couldn't open that photo");
        setPhoto(img);
      })
      .catch(() => Alert.alert("Couldn't open that photo"))
      .finally(() => setPhotoLoading(false));
  }, [photoUri]);

  const clear = () => {
    if (!strokes.length) return;
    Alert.alert('Clear the drawing?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setStrokes([]) },
    ]);
  };

  const close = () => {
    if (!strokes.length) return router.back();
    Alert.alert('Discard this drawing?', undefined, [
      { text: 'Keep drawing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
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
      });
      try {
        await api.uploadDrawing(file, { width, height, hasPhoto: !!photo });
      } finally {
        try {
          file.delete();
        } catch {}
      }
      router.back();
      setTimeout(() => Alert.alert('Sent ♡', "It'll be on their lock screen in a moment."), 300);
    } catch (err) {
      Alert.alert("Couldn't send", errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const hasContent = strokes.some((s) => !s.erase) || !!photo;

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <DrawingCanvas
        strokes={strokes}
        onStrokeEnd={(s) => setStrokes((prev) => [...prev, s])}
        color={color}
        width={erase ? size * 2 : size}
        erase={erase}
        photo={photo}
        onSize={setCanvasSize}
      />

      {photoLoading && (
        <View style={[StyleSheet.absoluteFill, s.center]} pointerEvents="none">
          <ActivityIndicator color={colors.rose} size="large" />
        </View>
      )}

      {/* Top bar */}
      <View style={[s.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <ToolButton label="✕" onPress={close} accessibilityLabel="Close" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <ToolButton label="↶" onPress={() => setStrokes((p) => p.slice(0, -1))} disabled={!strokes.length} accessibilityLabel="Undo" />
          <ToolButton label="🗑" onPress={clear} disabled={!strokes.length} accessibilityLabel="Clear" />
        </View>
      </View>

      {/* Bottom toolbar */}
      <View style={[s.bottom, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.palette}>
          {PALETTE.map((c) => (
            <Pressable
              key={c}
              accessibilityLabel={`Color ${c}`}
              onPress={() => {
                setColor(c);
                setErase(false);
              }}
              style={[s.swatch, { backgroundColor: c }, !erase && color === c && s.swatchActive]}
            />
          ))}
        </View>
        <View style={s.row}>
          <View style={s.sizes}>
            {SIZES.map((w) => (
              <Pressable key={w} onPress={() => setSize(w)} style={[s.sizeBtn, size === w && s.sizeActive]} accessibilityLabel={`Brush size ${w}`}>
                <View style={{ width: w, height: w, borderRadius: w, backgroundColor: erase ? colors.muted : color === '#FFFFFF' ? colors.line : color }} />
              </Pressable>
            ))}
            <Pressable onPress={() => setErase((e) => !e)} style={[s.sizeBtn, erase && s.sizeActive]} accessibilityLabel="Eraser">
              <Text style={{ fontSize: 20 }}>🧽</Text>
            </Pressable>
          </View>
          <Pressable onPress={send} disabled={!hasContent || sending} style={[s.send, (!hasContent || sending) && { opacity: 0.5 }]}>
            {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.sendText}>Send ♡</Text>}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function ToolButton(props: { label: string; onPress: () => void; disabled?: boolean; accessibilityLabel: string }) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      style={({ pressed }) => [s.tool, { opacity: props.disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Text style={{ fontSize: 20, color: colors.ink }}>{props.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  tool: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    elevation: 8,
  },
  palette: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: '#0002' },
  swatchActive: { borderWidth: 3, borderColor: colors.ink, transform: [{ scale: 1.15 }] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizes: { flexDirection: 'row', gap: 6 },
  sizeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sizeActive: { backgroundColor: colors.blush },
  send: { backgroundColor: colors.rose, borderRadius: radius.pill, paddingHorizontal: 24, height: 48, justifyContent: 'center', minWidth: 110, alignItems: 'center' },
  sendText: { color: '#fff', fontWeight: '800', fontSize: 17 },
});
