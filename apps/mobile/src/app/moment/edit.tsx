import { MOMENT_TITLE_MAX } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cardColor, HAND, isDark } from '../../components/BoardCard';
import { toIsoDate } from '../../components/CalendarSheet';
import { useDialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { Button, IconButton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { BACKGROUNDS } from '../../lib/drawing';
import { showOnBoard } from '../../lib/live';
import { momentImage, putMoment, useMoments } from '../../lib/moments';
import { pickPhoto } from '../../lib/photo';
import { downloadMessagePhoto, preparePhoto, type ReadyPhoto } from '../../lib/photo-upload';
import { colors, pinkCaret, radius, shadow, space } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { formatDate } from '../../lib/widget-data';

/** Adds a memory (optionally with a title from the list, or a photo from the chat) or edits one. You fill in the photo card itself. */
export default function EditMoment() {
  const params = useLocalSearchParams<{ id?: string; title?: string; date?: string; messageId?: string }>();
  const moments = useMoments();
  const existing = params.id ? (moments?.find((m) => m.id === params.id) ?? null) : null;
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const { width } = useWindowDimensions();
  const side = Math.min(width - 112, 300);

  const [title, setTitle] = useState(existing?.title ?? params.title?.slice(0, MOMENT_TITLE_MAX) ?? '');
  const [date, setDate] = useState(existing?.date ?? params.date ?? toIsoDate(new Date()));
  const [color, setColor] = useState(existing ? cardColor(existing) : BACKGROUNDS[1]!);
  const [photo, setPhoto] = useState<ReadyPhoto | null>(null);
  /** Editing: the photo it had was taken off. */
  const [removed, setRemoved] = useState(false);
  const [preparing, setPreparing] = useState(!!params.messageId);
  const [saving, setSaving] = useState(false);

  const current = existing?.photo && !removed ? existing : null;
  const hasPhoto = !!photo || !!current;

  // Opened from a photo in the chat: fetch that one.
  const { messageId } = params;
  useEffect(() => {
    if (!messageId) return;
    downloadMessagePhoto(messageId)
      .then(setPhoto)
      .catch((err) => toast(errorMessage(err), true))
      .finally(() => setPreparing(false));
  }, [messageId]);

  const choosePhoto = async () => {
    const choice = await dialog.choose<'library' | 'camera' | 'remove'>(hasPhoto ? 'Change the photo' : 'Add a photo', [
      { label: 'Choose a photo', value: 'library', icon: 'images' },
      { label: 'Take a photo', value: 'camera', icon: 'camera' },
      ...(hasPhoto ? [{ label: 'Remove photo', value: 'remove' as const, icon: 'trash-outline' as const, destructive: true }] : []),
    ]);
    if (!choice) return;
    if (choice === 'remove') {
      setPhoto(null);
      setRemoved(true);
      return;
    }
    try {
      const uri = await pickPhoto(choice);
      if (!uri) return;
      setPreparing(true);
      setPhoto(await preparePhoto(uri));
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setPreparing(false);
    }
  };

  const chooseDate = async () => {
    const picked = await dialog.pickDate({ title: 'When was it?', value: date });
    if (picked) setDate(picked);
  };

  const save = async () => {
    const name = title.trim();
    if (!name) return toast('Give it a title first');
    setSaving(true);
    try {
      if (existing && photo) await api.setMomentPhoto(existing.id, photo.uri);
      else if (existing?.photo && removed) await api.removeMomentPhoto(existing.id);
      const saved = existing
        ? await api.updateMoment(existing.id, { title: name, date, color })
        : await api.addMoment({ title: name, date, color, photoUri: photo?.uri ?? null });
      putMoment(saved);
      if (existing) return router.back();
      showOnBoard(saved.id);
      router.dismissTo('/board');
    } catch (err) {
      toast(errorMessage(err), true);
      setSaving(false);
    }
  };

  const photoArea = [s.photo, { width: side, height: side }, !hasPhoto && { backgroundColor: color }];
  const dark = isDark(color);
  return (
    <KeyboardAvoidingView style={s.screen} behavior="padding">
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[s.top, { paddingTop: insets.top + space(2) }]}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <Text style={s.heading}>{existing ? 'Edit memory' : 'New memory'}</Text>
        <View style={{ width: 46 }} />
      </View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space(5) }]} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.duration(360)}>
          <View style={s.card}>
            <Pressable
              onPress={() => void choosePhoto()}
              disabled={preparing || saving}
              style={photoArea}
              accessibilityRole="button"
              accessibilityLabel={hasPhoto ? 'Change photo' : 'Add a photo'}
            >
              {preparing ? (
                <ActivityIndicator color={colors.rose} />
              ) : photo ? (
                <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
              ) : current && headers ? (
                <Image
                  source={momentImage(current, 'image', headers)}
                  placeholder={momentImage(current, 'thumb', headers)}
                  placeholderContentFit="cover"
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                />
              ) : (
                <>
                  <Icon name="camera-outline" size={44} color={dark ? colors.roseSoft : colors.rose} />
                  <Text style={[s.photoText, dark && { color: colors.white }]}>Add a photo</Text>
                  <Text style={[s.photoSub, dark && { color: colors.roseSoft }]}>or leave it empty to show the date</Text>
                </>
              )}
              {hasPhoto && !preparing ? (
                <View style={s.change}>
                  <Icon name="camera" size={15} color={colors.roseDark} />
                  <Text style={s.changeText}>Change</Text>
                </View>
              ) : null}
            </Pressable>
            <TextInput
              {...pinkCaret}
              value={title}
              onChangeText={setTitle}
              placeholder="What happened?"
              placeholderTextColor={colors.roseSoft}
              maxLength={MOMENT_TITLE_MAX}
              returnKeyType="done"
              style={[s.titleInput, { width: side }]}
              accessibilityLabel="Title"
            />
            <Animated.View entering={ZoomIn.delay(260).duration(240)} style={s.pin}>
              <Icon name="heart" size={30} color={colors.rose} />
            </Animated.View>
          </View>
        </Animated.View>

        {!hasPhoto && !preparing ? (
          <Animated.View entering={FadeIn.duration(180)} style={s.palette}>
            {BACKGROUNDS.map((c) => (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                hitSlop={4}
                accessibilityLabel={`Card color ${c}`}
                style={[s.swatchRing, color === c && { borderColor: c === '#FFFFFF' || c === '#FFE4EA' ? colors.roseSoft : c }]}
              >
                <View style={[s.swatch, { backgroundColor: c }]} />
              </Pressable>
            ))}
          </Animated.View>
        ) : null}

        <Pressable onPress={() => void chooseDate()} style={({ pressed }) => [s.date, { transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
          <Icon name="calendar" size={20} color={colors.rose} />
          <Text style={s.dateText}>{formatDate(date)}</Text>
          <Icon name="chevron-down" size={16} color={colors.muted} />
        </Pressable>

        <View style={{ flex: 1, minHeight: space(5) }} />
        <Button
          title={existing ? 'Save' : 'Pin it to our board'}
          icon={existing ? 'checkmark' : 'heart'}
          onPress={() => void save()}
          loading={saving}
          disabled={preparing}
          big
          style={{ alignSelf: 'stretch' }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space(5),
    paddingBottom: space(2),
  },
  heading: { fontSize: 18, fontWeight: '800', color: colors.ink },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: space(6), paddingTop: space(6) },
  card: {
    padding: 16,
    paddingBottom: 10,
    borderRadius: 6,
    backgroundColor: colors.white,
    elevation: 6,
    shadowColor: '#3A1F2A',
    transform: [{ rotate: '-1.5deg' }],
  },
  photo: { borderRadius: 3, overflow: 'hidden', backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  photoText: { fontSize: 16, fontWeight: '800', color: colors.roseDark, marginTop: space(2) },
  photoSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  change: {
    position: 'absolute',
    right: space(2.5),
    bottom: space(2.5),
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: space(3),
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  changeText: { fontSize: 13, fontWeight: '800', color: colors.roseDark },
  titleInput: { fontFamily: HAND, fontSize: 27, color: colors.ink, textAlign: 'center', paddingVertical: space(2.5), marginTop: space(1) },
  pin: { position: 'absolute', top: -14, alignSelf: 'center' },
  palette: { flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-between', marginTop: space(7), marginBottom: -space(2) },
  swatchRing: { width: 38, height: 38, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: '#0001' },
  date: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2.5),
    marginTop: space(7),
    minHeight: 50,
    paddingHorizontal: space(5),
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    ...shadow.card,
  },
  dateText: { fontSize: 16, fontWeight: '700', color: colors.ink },
});
