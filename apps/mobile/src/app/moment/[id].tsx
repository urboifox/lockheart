import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cardColor, DayNote, HAND } from '../../components/BoardCard';
import { useDialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { momentImage, refreshMoments, removeMoment, useMoments } from '../../lib/moments';
import { tallText } from '../../lib/tall-text';
import { colors, space } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { formatDate, sinceDate } from '../../lib/widget-data';

/** One memory up close: the whole photo, its title, and how long ago it was. */
export default function MomentViewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const moments = useMoments();
  const moment = moments?.find((m) => m.id === id);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    refreshMoments().catch(() => {});
  }, []);
  // Deleted by the other one while you were looking.
  const gone = !!moments && !moment && !deleting;
  useEffect(() => {
    if (gone) router.back();
  }, [gone]);

  if (!moment || !headers) {
    return (
      <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.rose} size="large" />
      </View>
    );
  }

  const remove = async () => {
    const ok = await dialog.confirm({
      title: 'Take it off the board?',
      message: 'It will be gone for both of you.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await removeMoment(id);
      router.back();
    } catch (err) {
      setDeleting(false);
      toast(errorMessage(err), true);
    }
  };

  const maxW = width - 80;
  const ratio = moment.photo ? moment.photo.width / moment.photo.height : 1;
  const photoW = Math.min(maxW, height * 0.5 * ratio);

  return (
    <View style={s.screen}>
      <Animated.View entering={FadeInDown.duration(300)} style={[s.top, { paddingTop: insets.top + space(2) }]}>
        <IconButton icon="close" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <IconButton icon="pencil" label="Edit" onPress={() => router.push({ pathname: '/moment/edit', params: { id } })} />
        <IconButton icon="trash-outline" label="Delete" onPress={() => void remove()} disabled={deleting} />
      </Animated.View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space(8) }]}>
        <Animated.View entering={FadeInUp.duration(380)}>
          <View style={[s.card, { transform: [{ rotate: `${moment.tilt / 3}deg` }] }]}>
          {moment.photo ? (
            <Pressable onPress={() => router.push({ pathname: '/photo', params: { path: `/moments/${id}`, key: `moment-${id}-${moment.photo!.version}`, v: moment.photo!.version } })} accessibilityLabel="Open photo">
              <Image
                source={momentImage(moment, 'image', headers)}
                placeholder={momentImage(moment, 'thumb', headers)}
                placeholderContentFit="cover"
                style={{ width: photoW, height: photoW / ratio, borderRadius: 3, backgroundColor: colors.blush }}
                contentFit="cover"
                transition={200}
              />
            </Pressable>
          ) : (
            <DayNote date={moment.date} tint={cardColor(moment)} size={Math.min(maxW, 280)} />
          )}
          <Text style={[s.title, tallText(moment.title, 27), { maxWidth: Math.max(photoW, 200) }]}>{moment.title}</Text>
          <View style={s.pin}>
            <Icon name="heart" size={30} color={colors.rose} />
          </View>
          </View>
        </Animated.View>
        <Animated.View entering={FadeInUp.delay(120).duration(380)} style={{ alignItems: 'center' }}>
          <Text style={s.date}>{formatDate(moment.date)}</Text>
          <Text style={s.since}>{sinceDate(moment.date)}</Text>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  top: { flexDirection: 'row', gap: space(2), paddingHorizontal: space(5), paddingBottom: space(2) },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space(6), padding: space(5) },
  card: { padding: 16, paddingBottom: 14, borderRadius: 6, backgroundColor: colors.white, alignItems: 'center', elevation: 6, shadowColor: '#3A1F2A' },
  title: { fontFamily: HAND, fontSize: 27, lineHeight: 36, color: colors.ink, textAlign: 'center', marginTop: space(3) },
  pin: { position: 'absolute', top: -14 },
  date: { fontSize: 18, fontWeight: '800', color: colors.ink },
  since: { fontSize: 15, color: colors.muted, marginTop: 2 },
});
