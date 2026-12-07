import { create } from 'zustand';
import type { ShellProfile } from '@/contracts/generated';
import type { PaneId } from '@/domain/layout';

export interface TerminalSessionMeta {
  sessionId: string;
  pid: number;
  shellProfileId: string;
  elevated: boolean;
  status: 'running' | 'exited';
  exitCode: number | null;
}

export interface TerminalStoreState {
  profiles: ShellProfile[];
  sessions: Record<string, TerminalSessionMeta>;
  broadcastExcludedPaneIds: Record<PaneId, boolean>;

  setProfiles: (profiles: ShellProfile[]) => void;
  registerSession: (meta: Omit<TerminalSessionMeta, 'status' | 'exitCode'>) => void;
  markSessionExited: (sessionId: string, exitCode: number | null) => void;
  removeSession: (sessionId: string) => void;
  toggleBroadcastPaneExcluded: (paneId: PaneId) => void;
  resetTerminalStore: () => void;
}

export const useTerminalStore = create<TerminalStoreState>((set) => ({
  profiles: [],
  sessions: {},
  broadcastExcludedPaneIds: {},

  setProfiles: (profiles) => set({ profiles }),

  registerSession: (meta) =>
    set((state) => ({
      sessions: {
        ...state.sessions,
        [meta.sessionId]: {
          ...meta,
          status: 'running',
          exitCode: null,
        },
      },
    })),

  markSessionExited: (sessionId, exitCode) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            status: 'exited',
            exitCode,
          },
        },
      };
    }),

  removeSession: (sessionId) =>
    set((state) => {
      if (!state.sessions[sessionId]) return state;
      const next = { ...state.sessions };
      delete next[sessionId];
      return { sessions: next };
    }),

  toggleBroadcastPaneExcluded: (paneId) =>
    set((state) => ({
      broadcastExcludedPaneIds: {
        ...state.broadcastExcludedPaneIds,
        [paneId]: !state.broadcastExcludedPaneIds[paneId],
      },
    })),

  resetTerminalStore: () =>
    set({
      profiles: [],
      sessions: {},
      broadcastExcludedPaneIds: {},
    }),
}));
