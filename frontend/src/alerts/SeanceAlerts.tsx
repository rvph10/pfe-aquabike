import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { loadSeen, saveSeen } from './seen';

// `position` while the client waits, `expireLe` once a place is offered to them.
export type WaitingEntry = {
  seanceId: number;
  activite: string;
  debut: string;
  fin: string;
  statut: 'en_attente' | 'place_proposee';
  position: number | null;
  expireLe: string | null;
};

type Booking = { seanceId: number; fin: string; seanceAnnulee: boolean };

type SeanceAlerts = {
  offers: number;
  cancelled: number;
  show: (waiting: WaitingEntry[], bookings: Booking[]) => void;
};

const SeanceAlertsContext = createContext<SeanceAlerts>({ offers: 0, cancelled: 0, show: () => undefined });

function countOffers(waiting: WaitingEntry[]): number {
  return waiting.filter((entry) => entry.statut === 'place_proposee').length;
}

// The coming sessions the centre cancelled.
function cancelledIds(bookings: Booking[]): number[] {
  const now = new Date();
  return bookings.filter((booking) => booking.seanceAnnulee && new Date(booking.fin) > now).map((booking) => booking.seanceId);
}

// The badge of the client's sessions: places offered to answer, then cancellations not looked at yet.
// Loaded at sign-in and when the app comes back to the front; the sessions screen updates it with what it loads.
export function SeanceAlertsProvider({ children }: { children: ReactNode }) {
  const { status, roles } = useAuth();
  const client = status === 'signedIn' && roles.includes('client');
  const [offers, setOffers] = useState(0);
  const [cancelled, setCancelled] = useState<number[]>([]);
  const [seen, setSeen] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAttempt((count) => count + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!client) {
      setOffers(0);
      setCancelled([]);
      // The cancellations seen are kept on the device: a client who signs out leaves none for the next one.
      if (status === 'signedOut') {
        setSeen([]);
        saveSeen([]);
      }
      return;
    }
    loadSeen().then(setSeen);
    const controller = new AbortController();
    // The badge is only a hint: a failure leaves it as it was, and the sessions screen shows the error.
    Promise.all([
      api<WaitingEntry[]>('/liste-attente', { signal: controller.signal }),
      api<Booking[]>('/reservations', { signal: controller.signal }),
    ]).then(([waiting, bookings]) => {
      setOffers(countOffers(waiting));
      setCancelled(cancelledIds(bookings));
    }, () => undefined);
    return () => controller.abort();
  }, [client, status, attempt]);

  // The screen shows these lists: its cancellations are seen.
  const show = useCallback((waiting: WaitingEntry[], bookings: Booking[]) => {
    const ids = cancelledIds(bookings);
    setOffers(countOffers(waiting));
    setCancelled(ids);
    setSeen(ids);
    saveSeen(ids);
  }, []);

  return (
    <SeanceAlertsContext.Provider
      value={{ offers, cancelled: cancelled.filter((id) => !seen.includes(id)).length, show }}
    >
      {children}
    </SeanceAlertsContext.Provider>
  );
}

export function useSeanceAlerts(): SeanceAlerts {
  return useContext(SeanceAlertsContext);
}
