import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { Session, SessionState } from './Session';

export const SessionContext = createContext<Session | null>(null);

export function useSessionObj(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('SessionContext ausente');
  return s;
}

export function useSessionState<T>(selector: (s: SessionState) => T): T {
  const s = useSessionObj();
  return useStore(s.store, selector);
}
