import { syncLatestDrawing } from '../lib/lockscreen';
import { reportLocation } from '../lib/location';
import { getToken } from '../lib/session';
import { refreshWidget } from '../lib/widget';
import type { LockheartPush } from './push-data';

/** Shared by the headless background task and the foreground listener. */
export async function handlePush(msg: LockheartPush): Promise<void> {
  if (!(await getToken())) return;
  switch (msg.type) {
    case 'drawing':
      try {
        await syncLatestDrawing(msg.drawingId);
      } catch (err) {
        console.warn('[push] could not set lock screen', err);
      }
      // A drawing arriving is a good moment to refresh distance too.
      await reportLocation({ prompt: false });
      await refreshWidget();
      break;
    case 'paired':
    case 'couple_updated':
      await refreshWidget();
      break;
    case 'tap':
      // Visible notification; the vibration comes from its channel. Nothing else to do.
      break;
  }
}
