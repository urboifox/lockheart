import { useEffect, useState } from 'react';
import { errorMessage } from '../lib/api';
import { toast } from '../lib/toast';
import { Button } from './ui';

const WAIT_S = 30;

/** Emails another code, at most every half minute. The first one was just sent. */
export function SendAgain({ send }: { send: () => Promise<unknown> }) {
  const [left, setLeft] = useState(WAIT_S);
  const [busy, setBusy] = useState(false);
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const again = async () => {
    setBusy(true);
    try {
      await send();
      setLeft(WAIT_S);
      toast('Sent again');
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      title={waiting ? `Send again in ${left}s` : 'Send again'}
      variant="ghost"
      onPress={() => void again()}
      loading={busy}
      disabled={waiting}
    />
  );
}
