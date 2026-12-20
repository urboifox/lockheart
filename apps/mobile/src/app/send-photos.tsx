import { MESSAGE_MAX } from '@lockheart/shared';
import { Skia, type SkImage } from '@shopify/react-native-skia';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { photoBase, PhotoEditor } from '../components/PhotoEditor';
import { emptyDrawing, type DrawState } from '../lib/draw-history';
import { loadSkImage, renderImage } from '../lib/drawing';
import { pickPhotos } from '../lib/photo';
import { getPicks, MAX_PICKS, type PhotoToSend } from '../lib/photo-picks';
import { preparePhoto } from '../lib/photo-upload';
import { saveWebp } from '../lib/pictures';
import { colors, pinkCaret, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useKeyboardOpen } from '../lib/use-keyboard-open';
import { uuid } from '../lib/uuid';
import { Press } from '../components/Press';

const BACK = '#1A1014';
const OUT_SIDE = 1600;
/** Height of the row of buttons over the photo. */
const BAR = 64;

type Size = { width: number; height: number };
/** `image` and `drawn` only once you looked at it. `turned`: the image isn't the file anymore. */
type Pick = { id: string; uri: string; caption: string; image?: SkImage; turned?: boolean };

const newPick = (uri: string): Pick => ({ id: uuid(), uri, caption: '' });

/** A quarter turn to the right. */
function turn(image: SkImage): SkImage | null {
  const surface = Skia.Surface.Make(image.height(), image.width());
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.translate(image.height(), 0);
  canvas.rotate(90, 0, 0);
  canvas.drawImage(image, 0, 0);
  surface.flush();
  return surface.makeImageSnapshot().makeNonTextureImage();
}

/** The photos you picked for the chat: look, draw, write, and send them all at once. */
export default function SendPhotos() {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const keyboard = useKeyboardOpen();
  const [from] = useState(getPicks);
  const [picks, setPicks] = useState<Pick[]>(() => (from?.uris ?? []).map(newPick));
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  /** What's drawn on each, with its undo steps. */
  const drawings = useRef(new Map<string, DrawState>());
  const current = picks[Math.min(index, picks.length - 1)];

  // Fixed, so the keyboard never moves the photo under what you drew on it.
  const room = { width: window.width, height: window.height - insets.top - insets.bottom - BAR - 150 };
  const fit = useCallback(
    (image: SkImage): Size => {
      const k = Math.min(room.width / image.width(), room.height / image.height());
      return { width: Math.round(image.width() * k), height: Math.round(image.height() * k) };
    },
    [room.width, room.height],
  );

  const change = (id: string, part: Partial<Pick>) => setPicks((prev) => prev.map((p) => (p.id === id ? { ...p, ...part } : p)));

  // Opened one at a time, when you get to it.
  const waiting = current && !current.image ? current : null;
  useEffect(() => {
    if (!waiting) return;
    let gone = false;
    loadSkImage(waiting.uri)
      .catch(() => null)
      .then((image) => {
        if (gone) return;
        if (image) return setPicks((prev) => prev.map((p) => (p.id === waiting.id ? { ...p, image } : p)));
        toast('Couldn’t open that photo');
        setPicks((prev) => prev.filter((p) => p.id !== waiting.id));
      });
    return () => {
      gone = true;
    };
  }, [waiting]);
  const empty = !picks.length;
  useEffect(() => {
    if (empty) router.back();
  }, [empty]);

  const currentId = current?.id;
  const keep = useCallback(
    (state: DrawState) => {
      if (currentId) drawings.current.set(currentId, state);
    },
    [currentId],
  );

  const load = useCallback(() => (currentId && drawings.current.get(currentId)) || emptyDrawing(BACK), [currentId]);

  /** The photo with everything on it, as big as it's sent. */
  const flat = (image: SkImage, state: DrawState | undefined): SkImage => {
    if (!state || (!state.doc.strokes.length && !state.doc.layers.length)) return image;
    const size = fit(image);
    const longest = Math.max(image.width(), image.height());
    return renderImage({
      strokes: state.doc.strokes,
      layers: [photoBase(image, size), ...state.doc.layers],
      canvasWidth: size.width,
      canvasHeight: size.height,
      background: BACK,
      outWidth: image.width() * Math.min(1, OUT_SIDE / longest),
    });
  };

  const rotate = () => {
    if (!current?.image) return;
    const turned = turn(flat(current.image, drawings.current.get(current.id)));
    if (!turned) return;
    drawings.current.delete(current.id);
    // Another id: the editor starts over with the turned photo.
    const id = uuid();
    setPicks((prev) => prev.map((p) => (p.id === current.id ? { ...p, id, image: turned, turned: true } : p)));
  };

  const addMore = async () => {
    const more = await pickPhotos(MAX_PICKS - picks.length);
    if (!more.length) return;
    setIndex(picks.length);
    setPicks((prev) => [...prev, ...more.map(newPick)]);
  };
  const removeCurrent = () => {
    if (!current) return;
    drawings.current.delete(current.id);
    setPicks((prev) => prev.filter((p) => p.id !== current.id));
    setIndex((i) => Math.max(0, Math.min(i, picks.length - 2)));
  };

  const send = () => {
    from?.onSend(
      picks.map(({ id, uri, image, turned, caption }): PhotoToSend => {
        const state = drawings.current.get(id);
        const touched = turned || !!state?.doc.strokes.length || !!state?.doc.layers.length;
        return { caption: caption.trim(), make: async () => (image && touched ? saveWebp(flat(image, state)) : preparePhoto(uri)) };
      }),
    );
    router.back();
  };

  if (!current) return <View style={s.screen} />;
  return (
    <View style={s.screen}>
      <StatusBar style="light" />
      <View style={[s.stage, { top: insets.top + BAR, height: room.height }]}>
        {current.image ? null : <ActivityIndicator color={colors.white} size="large" />}
      </View>
      {current.image ? (
        <Animated.View
          key={current.id}
          entering={FadeIn.duration(180)}
          style={[s.stage, { top: insets.top, height: room.height + BAR }]}
          pointerEvents="box-none"
        >
          <PhotoEditor
            image={current.image}
            size={fit(current.image)}
            load={load}
            onChange={keep}
            bar={BAR}
            onRotate={rotate}
            onClose={() => router.back()}
            busy={busy}
            onBusy={setBusy}
          />
        </Animated.View>
      ) : null}

      {busy ? null : (
        <KeyboardAvoidingView behavior="padding" style={s.bottomSpace} pointerEvents="box-none">
          <Animated.View
            entering={FadeInDown.duration(200)}
            exiting={FadeOutDown.duration(140)}
            style={[s.bottom, { paddingBottom: keyboard ? space(3) : insets.bottom + space(3) }]}
          >
            {keyboard ? null : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} style={{ flexGrow: 0 }}>
                {picks.map((p, i) => {
                  const on = p.id === current.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => (on ? removeCurrent() : setIndex(i))}
                      accessibilityLabel={on ? 'Take this photo out' : `Photo ${i + 1}`}
                    >
                      <Image source={{ uri: p.uri }} style={[s.thumb, on && s.thumbOn]} contentFit="cover" />
                      {on && picks.length > 1 ? (
                        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)} style={s.remove}>
                          <Icon name="trash-outline" size={19} color={colors.white} />
                        </Animated.View>
                      ) : null}
                    </Pressable>
                  );
                })}
                {picks.length < MAX_PICKS ? (
                  <Pressable onPress={() => void addMore()} style={[s.thumb, s.add]} accessibilityLabel="Add more photos">
                    <Icon name="add" size={24} color={colors.white} />
                  </Pressable>
                ) : null}
              </ScrollView>
            )}
            <View style={s.row}>
              <TextInput
                {...pinkCaret}
                value={current.caption}
                onChangeText={(caption) => change(current.id, { caption })}
                multiline
                maxLength={MESSAGE_MAX}
                placeholder="Add a caption"
                placeholderTextColor="rgba(255,255,255,0.6)"
                style={s.caption}
              />
              <Press onPress={send} ripple="white" style={s.send} accessibilityLabel="Send">
                <Icon name="arrow-up" size={26} color={colors.white} />
                {picks.length > 1 ? (
                  <View style={s.count}>
                    <Text style={s.countText}>{picks.length}</Text>
                  </View>
                ) : null}
              </Press>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BACK },
  stage: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  bottomSpace: { flex: 1, justifyContent: 'flex-end' },
  bottom: { paddingHorizontal: space(3.5), paddingTop: space(3), gap: space(3), backgroundColor: 'rgba(26,16,20,0.82)' },
  strip: { gap: space(2) },
  thumb: { width: 50, height: 50, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.14)' },
  thumbOn: { borderWidth: 2.5, borderColor: colors.rose },
  remove: {
    ...StyleSheet.absoluteFill,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(26,16,20,0.45)',
  },
  add: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2.5) },
  caption: {
    flex: 1,
    minHeight: 50,
    maxHeight: 120,
    borderRadius: 25,
    paddingHorizontal: space(4.5),
    paddingVertical: 8,
    textAlignVertical: 'center',
    fontSize: 16,
    color: colors.white,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  send: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center' },
  count: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  countText: { fontSize: 12, fontWeight: '800', color: colors.roseDark },
});
