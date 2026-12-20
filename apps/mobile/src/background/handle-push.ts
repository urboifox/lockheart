import { api } from '../lib/api';
import { recordPushedDrawing } from '../lib/bg-health';
import { pingChat } from '../lib/live';
import { syncLatestDrawing } from '../lib/lockscreen';
import { reportLocation } from '../lib/location';
import { markTapSeen } from '../lib/prefs';
import { getToken } from '../lib/session';
import { refreshDrawingWidget, refreshWidget } from '../lib/widget';
import { canVoice } from '../lib/voice';
import { fetchVoice } from '../lib/voice-files';
import type { LockheartPush } from './push-data';

/** Shared by the headless background task and the foreground listener. */
export async function handlePush(msg: LockheartPush): Promise<void> {
  if (!(await getToken())) return;
  switch (msg.type) {
    case 'drawing':
      await recordPushedDrawing(msg.drawingId).catch(() => {});
      try {
        await syncLatestDrawing();
      } catch (err) {
        console.warn('[push] could not set lock screen', err);
      }
      await refreshDrawingWidget().catch((err) => console.warn('[push] drawing widget', err));
      // A drawing arriving is a good moment to refresh distance too.
      await reportLocation({ prompt: false });
      await refreshWidget();
      break;
    case 'paired':
    case 'couple_updated':
      await refreshWidget();
      break;
    case 'love':
      // The notification says it all; the heart shows next time the drawing is opened.
      break;
    case 'chat':
      pingChat();
      break;
    case 'arrived':
      // Turns one check into two on the other phone.
      await api.messagesArrived().catch(() => {});
      if (msg.voiceId && canVoice) await fetchVoice(msg.voiceId).catch(() => {});
      break;
    case 'moment':
      // The board refreshes itself when it's on screen.
      break;
    case 'opened':
      // The silent 'drawing' push sent with it does the work.
    case 'question':
    case 'kiss':
    case 'jar':
      break;
    case 'tap':
      // The notification channel already buzzed; remember it so the in-app check doesn't buzz again.
      if (msg.tapId) await markTapSeen(msg.tapId);
      break;
  }
}
