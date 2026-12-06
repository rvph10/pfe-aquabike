import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { loadWelcomed, saveWelcomed } from '../auth/storage';

type Welcome = {
  // Undefined until read from the phone.
  seen: boolean | undefined;
  markSeen: () => void;
};

const WelcomeContext = createContext<Welcome | null>(null);

export function WelcomeProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [seen, setSeen] = useState<boolean>();

  useEffect(() => {
    loadWelcomed().then(setSeen);
  }, []);

  const markSeen = useCallback(() => {
    setSeen(true);
    void saveWelcomed();
  }, []);

  // A client who signed in once has no need of the welcome screen again, even after signing out.
  useEffect(() => {
    if (status === 'signedIn' && seen === false) markSeen();
  }, [status, seen, markSeen]);

  return <WelcomeContext.Provider value={{ seen, markSeen }}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): Welcome {
  const context = useContext(WelcomeContext);
  if (context === null) throw new Error('useWelcome must be used inside WelcomeProvider');
  return context;
}
