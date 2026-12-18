import type { Drawing } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorMessage } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { formatWhen } from '../../lib/format';
import { saveDrawingToGallery } from '../../lib/gallery';
import { applyDrawingToLockScreen } from '../../lib/lockscreen';
import { colors, radius } from '../../lib/theme';
import { useAuthHeader } from '../../lib/use-auth-header';

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [busy, setBusy] = useState<null | 'lock' | 'save' | 'delete'>(null);

  useEffect(() => {
    api.drawing(id).then(setDrawing).catch((err) => {
      Alert.alert(errorMessage(err));
      router.back();
    });
  }, [id]);

  const run = async (kind: 'lock' | 'save', fn: () => Promise<void>, done: string) => {
    setBusy(kind);
    try {
      await fn();
      Alert.alert(done);
    } catch (err) {
      Alert.alert('Something went wrong', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = () =>
    Alert.alert('Delete this drawing?', 'It will be gone for both of you.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusy('delete');
          try {
            await api.deleteDrawing(id);
            router.back();
          } catch (err) {
            Alert.alert("Couldn't delete", errorMessage(err));
            setBusy(null);
          }
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: '#111' }}>
      {headers ? (
        <Image
          source={{ uri: `${API_URL}/drawings/${id}/image`, headers, cacheKey: `image-${id}` }}
          placeholder={{ uri: `${API_URL}/drawings/${id}/thumb`, headers, cacheKey: `thumb-${id}` }}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          transition={150}
        />
      ) : null}

      <View style={[s.top, { top: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={s.round} accessibilityLabel="Back">
          <Text style={{ fontSize: 20 }}>✕</Text>
        </Pressable>
        {drawing ? (
          <View style={s.meta}>
            <Text style={s.metaText}>
              {drawing.fromMe ? 'You' : (drawing.senderName ?? 'Them')} · {formatWhen(drawing.createdAt)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[s.actions, { paddingBottom: insets.bottom + 16 }]}>
        <Action label="Set as lock screen" icon="🔒" loading={busy === 'lock'} onPress={() => run('lock', () => applyDrawingToLockScreen(id), 'Done! Check your lock screen ♡')} />
        <Action label="Save to gallery" icon="⬇️" loading={busy === 'save'} onPress={() => run('save', () => saveDrawingToGallery(id), 'Saved to your gallery')} />
        <Action label="Delete" icon="🗑" loading={busy === 'delete'} onPress={remove} />
      </View>
    </View>
  );
}

function Action({ label, icon, onPress, loading }: { label: string; icon: string; onPress: () => void; loading: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={loading} style={({ pressed }) => [s.action, { opacity: pressed ? 0.7 : 1 }]}>
      {loading ? <ActivityIndicator color={colors.rose} /> : <Text style={{ fontSize: 22 }}>{icon}</Text>}
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  meta: { backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  metaText: { color: colors.ink, fontWeight: '600' },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 14,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  action: { alignItems: 'center', minWidth: 96, gap: 4 },
  actionText: { fontSize: 12, fontWeight: '600', color: colors.ink },
});
