import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { api, ApiError, setAuthHooks } from '../api/client';
import { registerPushToken } from '../notifications/registerPushToken';
import { loadRefreshToken, saveRefreshToken } from './storage';

export type Role = 'client' | 'admin' | 'secretaire' | 'accueil';

// Same roles as the backend's Staff policy.
export function isStaff(roles: Role[]): boolean {
  return roles.includes('admin') || roles.includes('secretaire') || roles.includes('accueil');
}

// Same roles as the backend's Secretariat policy: what the front desk student may not do.
export function isSecretariat(roles: Role[]): boolean {
  return roles.includes('admin') || roles.includes('secretaire');
}

// An employee who is not also a client: they sell from the Vente screen and manage sessions, they do not buy or book.
export function isStaffOnly(roles: Role[]): boolean {
  return isStaff(roles) && !roles.includes('client');
}

type SessionResponse = {
  accessToken: string;
  expiresIn: number;
  refreshToken: string | null;
  roles: Role[];
  profileRequired: boolean;
};

export type Profile = {
  nom: string;
  prenom: string;
  telephone: string | null;
  dateNaissance: string;
  adresse: string;
};

type AuthState = {
  status: 'loading' | 'signedOut' | 'signedIn';
  roles: Role[];
  profileRequired: boolean;
};

type AuthContextValue = AuthState & {
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  completeProfile: (profile: Profile) => Promise<void>;
  signOut: () => Promise<void>;
};

const signedOut: AuthState = { status: 'signedOut', roles: [], profileRequired: false };

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ ...signedOut, status: 'loading' });
  // Kept in memory only, never stored.
  const accessToken = useRef<string | null>(null);
  const pendingRefresh = useRef<Promise<string | null> | null>(null);

  const applySession = useCallback(async (session: SessionResponse) => {
    accessToken.current = session.accessToken;
    if (session.refreshToken !== null) await saveRefreshToken(session.refreshToken);
    setState({ status: 'signedIn', roles: session.roles, profileRequired: session.profileRequired });
  }, []);

  const clearSession = useCallback(async () => {
    accessToken.current = null;
    await saveRefreshToken(null);
    setState(signedOut);
  }, []);

  // Parallel 401s share one refresh request.
  const refresh = useCallback((): Promise<string | null> => {
    pendingRefresh.current ??= (async () => {
      try {
        const stored = await loadRefreshToken();
        if (Platform.OS !== 'web' && stored === null) {
          setState(signedOut);
          return null;
        }
        const session = await api<SessionResponse>('/auth/refresh', {
          method: 'POST',
          body: { refreshToken: stored },
        });
        await applySession(session);
        return session.accessToken;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) await clearSession();
        // Offline at startup: show the login screen but keep the stored session for the next launch.
        else setState((current) => (current.status === 'loading' ? signedOut : current));
        return null;
      } finally {
        pendingRefresh.current = null;
      }
    })();
    return pendingRefresh.current;
  }, [applySession, clearSession]);

  useEffect(() => {
    setAuthHooks({ accessToken: () => accessToken.current, refresh });
    void refresh();
    return () => setAuthHooks(null);
  }, [refresh]);

  // At each sign-in, and each launch with a saved session, so the account always has this phone's current token.
  // The prompt is only shown when the client chooses push in their profile. Without a development build there is
  // no token: the client keeps getting emails.
  useEffect(() => {
    if (state.status === 'signedIn' && Platform.OS !== 'web') {
      registerPushToken(false).catch(() => undefined);
    }
  }, [state.status]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      sendCode: (email) => api('/auth/code', { method: 'POST', body: { email } }),
      verifyCode: async (email, code) => {
        await applySession(await api<SessionResponse>('/auth/verify', { method: 'POST', body: { email, code } }));
      },
      completeProfile: async (profile) => {
        await api('/me/profile', { method: 'PUT', body: profile });
        // The client role is added to the session by the next refresh.
        await refresh();
      },
      signOut: async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        await clearSession();
      },
    }),
    [state, applySession, clearSession, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === null) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
