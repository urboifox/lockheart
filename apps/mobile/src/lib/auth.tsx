import type { AuthResponse, Me } from '@lockheart/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiRequestError, setUnauthorizedHandler } from './api';
import { getJson, setJson } from './kv';
import { setHandledSentAt, setLastAppliedDrawingId } from './prefs';
import { getToken, setToken } from './session';
import { clearChat } from './chat-cache';
import { clearMoments } from './moments';
import { clearVoices } from './voice-files';
import { dropBrokenVault, emptyVault } from './crypt/vault';
import { clearPictures } from './pictures';
import { resetWidgets } from './widget';

type AuthState = { status: 'loading'; me: null } | { status: 'signedOut'; me: null } | { status: 'signedIn'; me: Me };

type AuthContextValue = AuthState & {
  signIn: (res: AuthResponse) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<Me | null>;
  setMe: (me: Me) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const ME_KEY = 'me';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', me: null });

  const setMe = useCallback((me: Me) => {
    if (!me.paired) {
      clearMoments();
      clearChat();
      clearVoices();
      clearPictures();
      void emptyVault();
    }
    setState({ status: 'signedIn', me });
    void setJson(ME_KEY, me);
  }, []);

  const clearLocal = useCallback(async () => {
    await setToken(null);
    await setJson(ME_KEY, null);
    await setLastAppliedDrawingId(null);
    await setHandledSentAt(null);
    clearMoments();
    clearChat();
    clearVoices();
    clearPictures();
    await emptyVault();
    setState({ status: 'signedOut', me: null });
    void resetWidgets();
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api.me();
      setMe(me);
      return me;
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) await clearLocal();
      return null;
    }
  }, [clearLocal, setMe]);

  useEffect(() => {
    setUnauthorizedHandler(() => void clearLocal());
    (async () => {
      const token = await getToken();
      if (!token) return setState({ status: 'signedOut', me: null });
      // Show the cached profile right away so the app works offline; then refresh.
      const cached = await getJson<Me>(ME_KEY);
      if (cached) setState({ status: 'signedIn', me: cached });
      const fresh = await refreshMe();
      if (!fresh && !cached) {
        // Couldn't reach the server and nothing cached: stay signed in only if the token still exists.
        if (await getToken())
          setState({
            status: 'signedIn',
            me: { id: '', username: '', email: null, emailPending: null, displayName: null, coupleId: null, paired: false },
          });
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [clearLocal, refreshMe]);

  const signIn = useCallback(
    async (res: AuthResponse) => {
      await dropBrokenVault();
      await setToken(res.token);
      setMe(res.user);
    },
    [setMe],
  );

  const signOut = useCallback(async () => {
    try {
      await api.putPushToken(null);
      await api.logout();
    } catch {
      // Offline: still sign out locally.
    }
    await clearLocal();
  }, [clearLocal]);

  const value = useMemo(() => ({ ...state, signIn, signOut, refreshMe, setMe }), [state, signIn, signOut, refreshMe, setMe]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
