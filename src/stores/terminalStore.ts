import { create } from 'zustand';
import type {
  BackgroundTerminalDto,
  PromptState,
  ShellProfile,
  TerminalNotificationEvent,
} from '@/contracts/generated';
import type { PaneId } from '@/domain/layout';

export interface InAppTerminalToast {
  id: number;
  sessionId: string;
  title: string;
  body: string;
}

export interface TerminalSessionMeta {
  sessionId: string;
  pid: number;
  shellProfileId: string;
  elevated: boolean;
  status: 'running' | 'exited';
  exitCode: number | null;
  promptState: PromptState;
  cwd: string;
  initialCwd: string;
  createdAtMs: number;
  paneId: string | null;
  tabId: string | null;
  title: string | null;
  attached: boolean;
  persistent: boolean;
  /** True when this frontend window already has an active PtyStreamEvent channel for this session. */
  subscribed: boolean;
}

export interface TerminalStoreState {
  profiles: ShellProfile[];
  sessions: Record<string, TerminalSessionMeta>;
  broadcastExcludedPaneIds: Record<PaneId, boolean>;
  unreadNotifications: Record<string, TerminalNotificationEvent>;
  activeToast: InAppTerminalToast | null;
  preventSleepSessionIds: string[];

  setProfiles: (profiles: ShellProfile[]) => void;
  registerSession: (
    meta: Pick<TerminalSessionMeta, 'sessionId' | 'pid' | 'shellProfileId' | 'elevated'> &
      Partial<
        Pick<
          TerminalSessionMeta,
          | 'cwd'
          | 'initialCwd'
          | 'createdAtMs'
          | 'paneId'
          | 'tabId'
          | 'title'
          | 'attached'
          | 'persistent'
          | 'subscribed'
        >
      >,
  ) => void;
  syncFromBackendSessions: (list: readonly BackgroundTerminalDto[]) => void;
  markSubscribed: (sessionId: string, subscribed: boolean) => void;
  setSessionPromptState: (sessionId: string, promptState: PromptState) => void;
  setSessionCwd: (sessionId: string, cwd: string) => void;
  setSessionTitle: (sessionId: string, title: string | null) => void;
  markSessionExited: (sessionId: string, exitCode: number | null) => void;
  removeSession: (sessionId: string) => void;
  recordNotification: (
    event: TerminalNotificationEvent,
    toast?: Omit<InAppTerminalToast, 'id'>,
  ) => void;
  clearSessionNotification: (sessionId: string) => void;
  dismissToast: (id?: number) => void;
  setPreventSleepSessionIds: (sessionIds: string[]) => void;
  toggleBroadcastPaneExcluded: (paneId: PaneId) => void;
  resetTerminalStore: () => void;
}

export const useTerminalStore = create<TerminalStoreState>((set) => ({
  profiles: [],
  sessions: {},
  broadcastExcludedPaneIds: {},
  unreadNotifications: {},
  activeToast: null,
  preventSleepSessionIds: [],

  setProfiles: (profiles) => set({ profiles }),

  registerSession: (meta) =>
    set((state) => {
      const prev = state.sessions[meta.sessionId];
      const now = Date.now();
      return {
        sessions: {
          ...state.sessions,
          [meta.sessionId]: {
            sessionId: meta.sessionId,
            pid: meta.pid,
            shellProfileId: meta.shellProfileId,
            elevated: meta.elevated,
            status: 'running',
            exitCode: null,
            promptState: prev?.promptState ?? 'idle',
            cwd: meta.cwd ?? prev?.cwd ?? '',
            initialCwd: meta.initialCwd ?? meta.cwd ?? prev?.initialCwd ?? '',
            createdAtMs: meta.createdAtMs ?? prev?.createdAtMs ?? now,
            paneId: meta.paneId !== undefined ? meta.paneId : (prev?.paneId ?? null),
            tabId: meta.tabId !== undefined ? meta.tabId : (prev?.tabId ?? null),
            title: meta.title !== undefined ? meta.title : (prev?.title ?? null),
            attached: meta.attached ?? true,
            persistent: meta.persistent ?? !meta.elevated,
            subscribed: meta.subscribed ?? true,
          },
        },
      };
    }),

  syncFromBackendSessions: (list) =>
    set((state) => {
      const next: Record<string, TerminalSessionMeta> = {};
      for (const dto of list) {
        const prev = state.sessions[dto.sessionId];
        next[dto.sessionId] = {
          sessionId: dto.sessionId,
          pid: dto.pid,
          shellProfileId: dto.shellProfileId,
          elevated: dto.elevated,
          status: dto.status,
          exitCode: dto.exitCode ?? null,
          promptState: dto.promptState,
          cwd: dto.cwd,
          initialCwd: dto.initialCwd,
          createdAtMs: dto.createdAtMs,
          paneId: dto.paneId ?? null,
          tabId: dto.tabId ?? null,
          title: dto.title ?? null,
          attached: dto.attached,
          persistent: dto.persistent,
          subscribed: prev?.subscribed ?? false,
        };
      }
      // Preserve locally registered non-persistent sessions not returned by daemon-only broadcasts.
      for (const [id, existing] of Object.entries(state.sessions)) {
        if (!existing.persistent && !next[id]) {
          next[id] = existing;
        }
      }
      return { sessions: next };
    }),

  markSubscribed: (sessionId, subscribed) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing || existing.subscribed === subscribed) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: { ...existing, subscribed },
        },
      };
    }),

  setSessionPromptState: (sessionId, promptState) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing || existing.promptState === promptState) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            promptState,
          },
        },
      };
    }),

  setSessionCwd: (sessionId, cwd) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing || existing.cwd === cwd) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            cwd,
          },
        },
      };
    }),

  setSessionTitle: (sessionId, title) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      const normalized = title?.trim() ? title.trim() : null;
      if (!existing || existing.title === normalized) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            title: normalized,
          },
        },
      };
    }),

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
      const nextSessions = { ...state.sessions };
      delete nextSessions[sessionId];
      const nextUnread = { ...state.unreadNotifications };
      delete nextUnread[sessionId];
      return {
        sessions: nextSessions,
        unreadNotifications: nextUnread,
        preventSleepSessionIds: state.preventSleepSessionIds.filter((id) => id !== sessionId),
      };
    }),

  recordNotification: (event, toast) =>
    set((state) => ({
      unreadNotifications: {
        ...state.unreadNotifications,
        [event.sessionId]: event,
      },
      ...(toast
        ? {
            activeToast: {
              id: (state.activeToast?.id ?? 0) + 1,
              ...toast,
            },
          }
        : {}),
    })),

  clearSessionNotification: (sessionId) =>
    set((state) => {
      if (!state.unreadNotifications[sessionId]) return state;
      const next = { ...state.unreadNotifications };
      delete next[sessionId];
      return { unreadNotifications: next };
    }),

  dismissToast: (id) =>
    set((state) => {
      if (!state.activeToast) return state;
      if (id !== undefined && state.activeToast.id !== id) return state;
      return { activeToast: null };
    }),

  setPreventSleepSessionIds: (preventSleepSessionIds) => set({ preventSleepSessionIds }),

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
      unreadNotifications: {},
      activeToast: null,
      preventSleepSessionIds: [],
    }),
}));
