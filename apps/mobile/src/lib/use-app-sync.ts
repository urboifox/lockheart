import { HEARTBEAT } from '@lockheart/shared';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Vibration } from 'react-native';
import { handlePush } from '../background/handle-push';
import { parsePushData } from '../background/push-data';
import { api } from './api';
import { useAuth } from './auth';
import { checkMissedPush } from './bg-health';
import { forgetKeys, refreshKeys } from './keys-state';
import { setLive, showOnBoard } from './live';
import { syncLatestDrawing } from './lockscreen';
import { reportLocation } from './location';
import { ensureNotificationChannels, isPushReady, registerForPush } from './notifications';
import { getLastSeenTap, markTapSeen } from './prefs';
import { toast } from './toast';
import { refreshDrawingWidget, refreshWidget } from './widget';
import { loadWidgetDrawing } from './widget-data';

/** How often the open app checks for taps and drawings (works without push / Firebase). */
const POLL_MS = 4000;
/** Taps older than this when first seen are not buzzed (e.g. sent hours ago while the app was closed). */
const TAP_FRESH_MS = 2 * 60_000;

let lastBuzzed: string | null = null;
/**
 * Their heartbeat while the app is open. Android keeps notifications silent then (see setNotificationHandler),
 * so the app vibrates itself. The push and the live check can both bring the same tap: it buzzes once.
 */
function buzzTap(id: string) {
  if (id === lastBuzzed) return;
  lastBuzzed = id;
  Vibration.vibrate([...HEARTBEAT.vibration]);
}

/**
 * Everything that should happen when the app is opened (or comes back to the foreground):
 * register for push, report location, catch up on a drawing whose push was missed (Doze),
 * and refresh the widgets. While the app is open it also checks every few seconds for
 * "thinking of you" taps and new drawings, so they arrive even without push.
 */
export function useAppSync() {
  const { status, me, refreshMe } = useAuth();
  const signedIn = status === 'signedIn';
  const paired = signedIn && me.paired;
  const pushRegistered = useRef(false);
  const keysMark = useRef('');

  // Channels exist from the very first launch.
  useEffect(() => {
    ensureNotificationChannels().catch((e) => console.warn('[channels]', e));
  }, []);

  useEffect(() => {
    if (!signedIn) {
      pushRegistered.current = false;
      setLive({ unread: 0, partnerStatus: undefined, jar: null });
      return;
    }
    let cancelled = false;
    const run = async () => {
      if (!pushRegistered.current) {
        pushRegistered.current = (await registerForPush()) != null;
      }
      if (!paired || cancelled) return;
      await reportLocation({ prompt: true });
      const synced = await syncLatestDrawing().catch((e) => console.warn('[sync] lock screen', e));
      // Had to apply it ourselves on open: was the push held back by the phone?
      if (synced === 'applied') await checkMissedPush(isPushReady()).catch(() => {});
      await refreshDrawingWidget().catch((e) => console.warn('[sync] drawing widget', e));
      await refreshWidget();
    };
    void run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void run();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [signedIn, paired]);

  // The couple's key, before anything is shown or sent.
  useEffect(() => {
    if (!paired) return forgetKeys();
    keysMark.current = '';
    void refreshKeys(me);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshKeys();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new name isn't a new key
  }, [paired, me?.id, me?.coupleId]);

  // Live check while the app is in the foreground.
  useEffect(() => {
    if (!paired) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let busy = false;
    /** Nothing checked yet since the app came to the front. */
    let first = true;
    const check = async () => {
      if (busy) return;
      busy = true;
      const justOpened = first;
      first = false;
      try {
        const { tap, unread, partnerStatus, jar, keys } = await api.live();
        if (keys !== keysMark.current) {
          keysMark.current = keys;
          void refreshKeys();
        }
        setLive({ unread, partnerStatus, jar });
        if (tap && tap.id !== (await getLastSeenTap())) {
          await markTapSeen(tap.id);
          // One from before you opened the app already buzzed as a notification, if push works.
          const fresh = Date.now() - new Date(tap.createdAt).getTime() < TAP_FRESH_MS;
          if (fresh && (!justOpened || !isPushReady())) buzzTap(tap.id);
          // With push there's a banner already.
          if (fresh && !isPushReady()) {
            toast(`${tap.senderName ?? 'Your love'} is thinking of you`);
          }
        }
        const prev = await loadWidgetDrawing();
        await syncLatestDrawing().catch(() => null);
        const next = await refreshDrawingWidget().catch(() => null);
        if (prev && next && next !== prev.id) {
          const d = await loadWidgetDrawing();
          toast(`New drawing from ${d?.senderName ?? 'your love'}`);
        }
      } catch {
        // Offline for a moment: try again next tick.
      } finally {
        busy = false;
      }
    };
    const start = () => {
      if (timer) return;
      first = true;
      void check();
      timer = setInterval(check, POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      stop();
      sub.remove();
    };
  }, [paired]);

  // Tapping a notification opens what it's about.
  const opened = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!paired || !opened) return;
    // Forget it, or it would open again after the app reloads.
    Notifications.clearLastNotificationResponse();
    const msg = parsePushData(opened.notification.request.content.data) ?? parsePushData(opened.notification.request.trigger);
    if (msg?.type === 'chat') router.navigate('/chat');
    else if (msg?.type === 'love' || msg?.type === 'opened') router.navigate({ pathname: '/drawing/[id]', params: { id: msg.drawingId } });
    else if (msg?.type === 'question') router.navigate('/question');
    else if (msg?.type === 'kiss') router.navigate('/kiss');
    else if (msg?.type === 'jar') router.navigate('/jar');
    // Their new status: it's at the top of home.
    else if (msg?.type === 'couple_updated') router.navigate('/');
    else if (msg?.type === 'moment') {
      if (msg.momentId) showOnBoard(msg.momentId);
      router.navigate('/board');
    }
  }, [paired, opened]);

  useEffect(() => {
    if (!signedIn) return;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const msg = parsePushData(n.request.content.data) ?? parsePushData(n.request.trigger);
      if (!msg) return;
      if (msg.type === 'paired') void refreshMe();
      if (msg.type === 'tap' && AppState.currentState === 'active') buzzTap(msg.tapId ?? n.request.identifier);
      void handlePush(msg);
    });
    return () => sub.remove();
  }, [signedIn, refreshMe]);
}
