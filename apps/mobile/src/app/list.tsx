import { TODO_MAX, type Todo } from '@lockheart/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { tallText } from '../lib/tall-text';
import { colors, pinkCaret, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useKeyboardOpen } from '../lib/use-keyboard-open';
import { usePoll } from '../lib/use-poll';

const layout = LinearTransition.duration(240).easing(Easing.out(Easing.cubic));
/** Long enough to enjoy the line being drawn before the question comes up. */
const ASK_AFTER_MS = 650;

/** Plans and wishes. Finishing one draws a line through it and offers to put it on the board. */
export default function TogetherList() {
  const dialog = useDialog();
  const insets = useSafeAreaInsets();
  const typing = useKeyboardOpen();
  const [items, setItems] = useState<Todo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Answers that left the server before our latest change would undo it on screen: skip those.
  const version = useRef(0);

  const refresh = async () => {
    const v = version.current;
    try {
      const { items: fresh } = await api.todos();
      if (v !== version.current) return;
      setItems(fresh);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  usePoll(() => void refresh(), 6000);

  /** Shows a change at once, saves it, and goes back to the server's list if that fails. */
  const change = async (apply: (prev: Todo[]) => Todo[], save: () => Promise<unknown>): Promise<boolean> => {
    version.current++;
    setItems((prev) => apply(prev ?? []));
    try {
      await save();
      return true;
    } catch (err) {
      toast(errorMessage(err), true);
      version.current++;
      void refresh();
      return false;
    } finally {
      version.current++;
    }
  };

  const submit = async () => {
    const title = text.trim();
    if (!title || busy) return;
    if (editing) {
      const id = editing;
      setEditing(null);
      setText('');
      await change(
        (prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)),
        () => api.updateTodo(id, { title }),
      );
      return;
    }
    setBusy(true);
    try {
      const todo = await api.addTodo(title);
      version.current++;
      setItems((prev) => [todo, ...(prev ?? []).filter((t) => t.id !== todo.id)]);
      setText('');
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (todo: Todo) => {
    const done = !todo.doneAt;
    const saved = change(
      (prev) => prev.map((t) => (t.id === todo.id ? { ...t, doneAt: done ? new Date().toISOString() : null } : t)),
      () => api.updateTodo(todo.id, { done }),
    );
    if (!done) return;
    const [ok] = await Promise.all([saved, new Promise((r) => setTimeout(r, ASK_AFTER_MS))]);
    if (!ok) return;
    const add = await dialog.confirm({
      title: 'You did it!',
      message: `Put “${todo.title}” on your board, with the date and a photo?`,
      confirmLabel: 'Add to our board',
    });
    if (add) router.push({ pathname: '/moment/edit', params: { title: todo.title } });
  };

  const options = async (todo: Todo) => {
    const choice = await dialog.choose<'edit' | 'delete'>(todo.title, [
      { label: 'Edit', value: 'edit', icon: 'pencil' },
      { label: 'Delete', value: 'delete', icon: 'trash-outline', destructive: true },
    ]);
    if (choice === 'edit') {
      setEditing(todo.id);
      setText(todo.title);
      setTimeout(() => input.current?.focus(), 200);
    } else if (choice === 'delete') {
      await change(
        (prev) => prev.filter((t) => t.id !== todo.id),
        () => api.deleteTodo(todo.id),
      );
    }
  };

  const open = items?.filter((t) => !t.doneAt) ?? [];
  const done = items?.filter((t) => t.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)) ?? [];

  return (
    <KeyboardAvoidingView style={s.screen} behavior="padding" keyboardVerticalOffset={insets.top + 56}>
      {items == null ? (
        <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>
      ) : items.length === 0 ? (
        <Animated.View entering={FadeIn.duration(300)} style={s.center}>
          <View style={s.emptyIcon}>
            <Icon name="sparkles" size={32} color={colors.rose} />
          </View>
          <Text style={s.emptyTitle}>What do you want to do together?</Text>
          <Muted style={{ textAlign: 'center' }}>A trip, a movie, a recipe, a big wish. Write the first one below.</Muted>
        </Animated.View>
      ) : (
        <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
          {open.map((t) => (
            <Row key={t.id} todo={t} onToggle={() => void toggle(t)} onOptions={() => void options(t)} />
          ))}
          {done.length ? (
            <Animated.Text key="done" layout={layout} entering={FadeIn} style={s.section}>
              Done together · {done.length}
            </Animated.Text>
          ) : null}
          {done.map((t) => (
            <Row key={t.id} todo={t} onToggle={() => void toggle(t)} onOptions={() => void options(t)} />
          ))}
        </ScrollView>
      )}

      <View style={[s.composer, { paddingBottom: (typing ? 0 : insets.bottom) + space(3) }]}>
        <TextInput
          {...pinkCaret}
          ref={input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => void submit()}
          submitBehavior="submit"
          returnKeyType="done"
          maxLength={TODO_MAX}
          placeholder="Someday we should…"
          placeholderTextColor={colors.muted}
          style={s.input}
        />
        {editing ? (
          <Pressable
            onPress={() => {
              setEditing(null);
              setText('');
            }}
            style={s.cancel}
            accessibilityLabel="Cancel editing"
          >
            <Icon name="close" size={22} color={colors.muted} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => void submit()}
          disabled={!text.trim() || busy}
          style={({ pressed }) => [s.add, { opacity: text.trim() ? 1 : 0.4, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
          accessibilityLabel={editing ? 'Save' : 'Add'}
        >
          {busy ? <ActivityIndicator color={colors.white} /> : <Icon name={editing ? 'checkmark' : 'add'} size={26} color={colors.white} />}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

type TextLine = { x: number; y: number; width: number; height: number };

function Row({ todo, onToggle, onOptions }: { todo: Todo; onToggle: () => void; onOptions: () => void }) {
  const done = !!todo.doneAt;
  const [lines, setLines] = useState<TextLine[]>([]);
  const strike = useSharedValue(done ? 1 : 0);
  const pop = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    strike.set(withTiming(done ? 1 : 0, { duration: done ? 420 : 180, easing: Easing.inOut(Easing.cubic) }));
    if (done) pop.set(withSequence(withTiming(1.3, { duration: 130 }), withDelay(20, withTiming(1, { duration: 200 }))));
  }, [done, pop, strike]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  const textStyle = useAnimatedStyle(() => ({ opacity: 1 - strike.get() * 0.45 }));

  return (
    <Animated.View layout={layout} entering={FadeInDown.duration(260)} exiting={FadeOut.duration(160)}>
      <Pressable
        onPress={onToggle}
        onLongPress={onOptions}
        delayLongPress={300}
        style={({ pressed }) => [s.row, done && s.rowDone, { transform: [{ scale: pressed ? 0.985 : 1 }] }]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={todo.title}
      >
        <Animated.View style={popStyle}>
          <Icon name={done ? 'heart' : 'heart-outline'} size={26} color={done ? colors.rose : colors.roseSoft} />
        </Animated.View>
        <View style={{ flex: 1 }}>
          <Animated.Text
            style={[s.rowText, tallText(todo.title, 16), textStyle]}
            onTextLayout={(e) => setLines(e.nativeEvent.lines.map(({ x, y, width, height }) => ({ x, y, width, height })))}
          >
            {todo.title}
          </Animated.Text>
          {lines.map((l, i) => (
            <Strike key={i} line={l} index={i} count={lines.length} progress={strike} />
          ))}
        </View>
        <Pressable onPress={onOptions} hitSlop={10} accessibilityLabel="Options">
          <Icon name="ellipsis-horizontal" size={18} color={colors.roseSoft} />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

/** The line through one line of text. With several lines they're drawn one after the other. */
function Strike({ line, index, count, progress }: { line: TextLine; index: number; count: number; progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    width: line.width * Math.min(1, Math.max(0, progress.get() * count - index)),
  }));
  return <Animated.View pointerEvents="none" style={[s.strike, { left: line.x, top: line.y + line.height / 2 }, style]} />;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space(4), marginBottom: space(1.5), textAlign: 'center' },
  list: { padding: space(5), gap: space(2.5) },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: space(3), marginLeft: space(1) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    minHeight: 58,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    borderRadius: radius.md,
    backgroundColor: colors.white,
    ...shadow.card,
  },
  rowDone: { backgroundColor: colors.blush, elevation: 0, shadowOpacity: 0 },
  rowText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.ink },
  strike: { position: 'absolute', height: 2, borderRadius: 1, backgroundColor: colors.rose },
  composer: { flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(5), paddingTop: space(2) },
  input: {
    flex: 1,
    minHeight: 50,
    borderRadius: 25,
    paddingHorizontal: space(5),
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cancel: { width: 40, height: 50, alignItems: 'center', justifyContent: 'center' },
  add: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center' },
});
