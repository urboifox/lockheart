import type { Drawing } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../../components/Dialog';
import { Icon, type IconName } from '../../components/Icon';
import { LoveButton } from '../../components/LoveButton';
import { IconButton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { formatOpens, formatWhen } from '../../lib/format';
import { saveDrawingToGallery } from '../../lib/gallery';
import { applyDrawingToLockScreen } from '../../lib/lockscreen';
import { colors, radius } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { useCouple } from '../../lib/use-couple';
import { useOnlyPicture } from '../../lib/use-only-picture';
import { refreshDrawingWidget } from '../../lib/widget';

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const { alone, toggle, above, below, top, touches } = useOnlyPicture();
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [busy, setBusy] = useState<null | 'lock' | 'save' | 'resend' | 'delete'>(null);
  const { couple } = useCouple();
  const partnerName = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : null;

  useEffect(() => {
    api
      .drawing(id)
      .then(setDrawing)
      .catch((err) => {
        toast(errorMessage(err));
        router.back();
      });
  }, [id]);

  const run = async (kind: 'lock' | 'save' | 'resend', fn: () => Promise<void>, done: string) => {
    setBusy(kind);
    try {
      await fn();
      toast(done);
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setBusy(null);
    }
  };

  const waiting = !!drawing?.opensAt;
  const resend = () =>
    run(
      'resend',
      async () => {
        await api.resendDrawing(id);
        if (waiting) setDrawing(await api.drawing(id));
      },
      `Sent${partnerName ? ` to ${partnerName}` : ''}${waiting ? '' : ' again'}`,
    );

  const toggleLove = async () => {
    if (!drawing) return;
    const loved = !drawing.loved;
    setDrawing({ ...drawing, loved });
    try {
      await api.loveDrawing(id, loved);
    } catch (err) {
      setDrawing((d) => (d ? { ...d, loved: !loved } : d));
      toast(errorMessage(err), true);
    }
  };

  const remove = async () => {
    const ok = await dialog.confirm({
      title: 'Delete this drawing?',
      message: 'It will be gone for both of you.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setBusy('delete');
    try {
      await api.deleteDrawing(id);
      void refreshDrawingWidget().catch(() => {});
      toast('Deleted');
      router.back();
    } catch (err) {
      toast(`Couldn’t delete. ${errorMessage(err)}`, true);
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#1A1014' }}>
      <StatusBar hidden={alone} />
      {headers ? (
        <Animated.View entering={FadeIn.duration(300)} style={StyleSheet.absoluteFill}>
          <Image
            source={{ uri: `${API_URL}/drawings/${id}/image`, headers, cacheKey: `image-${id}` }}
            placeholder={{ uri: `${API_URL}/drawings/${id}/thumb`, headers, cacheKey: `thumb-${id}` }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={200}
          />
        </Animated.View>
      ) : null}

      <Pressable style={StyleSheet.absoluteFill} onPress={toggle} accessibilityLabel={alone ? 'Show the buttons' : 'Only the picture'} />

      <Animated.View style={[s.top, { top: top + 8 }, above]} pointerEvents={touches}>
        <Animated.View entering={FadeInDown.duration(350)} style={s.topRow} pointerEvents="box-none">
          <IconButton icon="close" label="Back" onPress={() => router.back()} tone="glass" />
          {drawing ? (
            <View style={s.meta}>
              <Text style={s.metaText}>
                {drawing.opensAt
                  ? `Opens ${formatOpens(drawing.opensAt)}`
                  : `${drawing.fromMe ? 'You' : (drawing.senderName ?? 'Them')} · ${formatWhen(drawing.createdAt)}`}
              </Text>
              {drawing.opensAt ? <Icon name="time" size={16} color={colors.rose} /> : null}
              {drawing.fromMe && drawing.loved ? (
                <View style={s.lovedBy} accessibilityLabel={`Loved by ${partnerName ?? 'your love'}`}>
                  <Icon name="heart" size={16} color={colors.rose} />
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {drawing && !drawing.fromMe ? <LoveButton loved={!!drawing.loved} onPress={() => void toggleLove()} /> : null}
        </Animated.View>
      </Animated.View>

      <Animated.View style={[s.bottom, below]} pointerEvents={touches}>
        <Animated.View entering={FadeInUp.duration(400)} style={[s.actions, { paddingBottom: insets.bottom + 16 }]}>
          <Action
            label={waiting ? 'Send now' : 'Send again'}
            icon="paper-plane-outline"
            loading={busy === 'resend'}
            onPress={() => void resend()}
          />
          <Action
            label="Lock screen"
            icon="phone-portrait-outline"
            loading={busy === 'lock'}
            onPress={() => run('lock', () => applyDrawingToLockScreen(id), 'Set as your lock screen')}
          />
          <Action
            label="Save"
            icon="download-outline"
            loading={busy === 'save'}
            onPress={() => run('save', () => saveDrawingToGallery(id), 'Saved to your gallery')}
          />
          <Action label="Delete" icon="trash-outline" loading={busy === 'delete'} onPress={remove} danger />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function Action({
  label,
  icon,
  onPress,
  loading,
  danger,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  loading: boolean;
  danger?: boolean;
}) {
  const fg = danger ? colors.danger : colors.roseDark;
  return (
    <Pressable onPress={onPress} disabled={loading} style={({ pressed }) => [s.action, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
      <View style={[s.actionIcon, danger && { backgroundColor: colors.dangerSoft }]}>
        {loading ? <ActivityIndicator color={fg} /> : <Icon name={icon} size={22} color={fg} />}
      </View>
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', left: 12, right: 12 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  lovedBy: { marginRight: -2 },
  metaText: { color: colors.ink, fontWeight: '600' },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 16,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  action: { alignItems: 'center', minWidth: 76, gap: 6 },
  actionIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 13, fontWeight: '600', color: colors.ink },
});
