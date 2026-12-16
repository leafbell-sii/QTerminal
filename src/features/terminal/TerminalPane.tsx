import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PaneId, PaneTab } from '@/domain/layout';
import { resolveBroadcastTargets } from '@/domain/terminal';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { decodeBase64ToBytes } from '@/shared/utils/base64';
import { useExplorerStore } from '@/stores/explorerStore';
import { useLayoutStore } from '@/stores/layoutStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { terminalPool } from './TerminalInstancePool';
import './terminal.css';

interface TerminalPaneProps {
  workspaceId?: string;
  isActiveWorkspace?: boolean;
  paneId: PaneId;
  tab: PaneTab;
  t: Translator;
}

const DEFAULT_COLS = 100;
const DEFAULT_ROWS = 28;

export function TerminalPane({
  workspaceId,
  isActiveWorkspace = true,
  paneId,
  tab,
  t,
}: TerminalPaneProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const paneRootRef = useRef<HTMLDivElement | null>(null);
  const spawningRef = useRef(false);
  const attachingRef = useRef(false);
  const [spawnError, setSpawnError] = useState<string | null>(null);

  const focusedPaneId = useLayoutStore((state) => state.focusedPaneId);
  const activeModal = useUiStore((state) => state.activeModal);
  const theme = useSettingsStore((state) => state.theme);
  const profiles = useTerminalStore((state) => state.profiles);
  const sessionMeta = useTerminalStore((state) =>
    tab.terminalSessionId ? state.sessions[tab.terminalSessionId] : undefined,
  );
  const isDropHover = useUiStore(
    (state) =>
      (state.activeFileDrag?.hoverPaneId === paneId &&
        state.activeFileDrag.operation === 'insert_path') ||
      state.externalDropHover.paneId === paneId,
  );

  const isFocused = isActiveWorkspace && focusedPaneId === paneId;
  const activeSessionId =
    tab.terminalSessionId && !tab.terminalSessionId.startsWith('pending-')
      ? tab.terminalSessionId
      : null;

  useEffect(() => {
    terminalPool.setTheme(theme);
  }, [theme]);

  const resolvedProfileId = useMemo(() => {
    if (profiles.length === 0) {
      return tab.shellProfileId || 'auto:pwsh';
    }
    const exact = profiles.find((p) => p.id === tab.shellProfileId);
    if (exact) return exact.id;
    const autoMatch = profiles.find((p) => p.id === `auto:${tab.shellProfileId}`);
    if (autoMatch) return autoMatch.id;
    return profiles[0]?.id ?? 'auto:cmd';
  }, [profiles, tab.shellProfileId]);

  const spawnSession = useCallback(async () => {
    if (!isLiveBackend || spawningRef.current) {
      return;
    }
    spawningRef.current = true;
    setSpawnError(null);

    try {
      const enableOscSync = useSettingsStore.getState().settings.terminal.enableOscCwdSync;
      const pendingStartupCmd = tab.startupCommand?.trim() || null;
      const waitForPrompt = tab.startupCommandWaitForPrompt ?? true;
      let startupDispatched = false;
      let startupFallbackTimer: number | null = null;

      const dispatchStartupIfNeeded = (sessionId: string) => {
        if (!pendingStartupCmd || startupDispatched) return;
        startupDispatched = true;
        if (startupFallbackTimer !== null) {
          window.clearTimeout(startupFallbackTimer);
          startupFallbackTimer = null;
        }
        void api.terminalWrite([sessionId], `${pendingStartupCmd}\r`).catch(() => {});
      };

      const response = await api.terminalSpawn(
        {
          shellProfileId: resolvedProfileId,
          cwd: tab.path,
          cols: DEFAULT_COLS,
          rows: DEFAULT_ROWS,
          elevated: tab.elevated,
          enableOscSync,
          paneId,
          tabId: tab.id,
          ...(pendingStartupCmd
            ? {
                startupCommand: pendingStartupCmd,
                startupCommandWaitForPrompt: waitForPrompt,
              }
            : {}),
        },
        (event) => {
          if (event.type === 'output') {
            terminalPool.writeOutput(response.sessionId, decodeBase64ToBytes(event.dataBase64));
          } else if (event.type === 'cwdChanged') {
            useTerminalStore.getState().setSessionCwd(response.sessionId, event.winPath);
            useLayoutStore
              .getState()
              .setTabPathFromTerminal(paneId, tab.id, event.winPath, workspaceId);
          } else if (event.type === 'promptState') {
            const prevState = useTerminalStore.getState().sessions[response.sessionId]?.promptState;
            useTerminalStore.getState().setSessionPromptState(response.sessionId, event.state);
            if (prevState === 'executing' && event.state === 'idle') {
              useExplorerStore.getState().notifyGitStatusMayHaveChanged();
            }
            if (event.state === 'idle') {
              dispatchStartupIfNeeded(response.sessionId);
              const layoutState = useLayoutStore.getState();
              const targetWs = workspaceId
                ? layoutState.workspaces.find((w) => w.id === workspaceId)
                : layoutState;
              const latestTab = targetWs?.panes[paneId]?.tabs.find((item) => item.id === tab.id);
              if (latestTab && !latestTab.syncLocked && latestTab.pendingSyncPath) {
                const pendingPath = latestTab.pendingSyncPath;
                void api
                  .terminalSyncCd(response.sessionId, pendingPath, false)
                  .then((syncRes) => {
                    if (syncRes.applied) {
                      useLayoutStore
                        .getState()
                        .setTabPendingSyncPath(paneId, tab.id, null, workspaceId);
                    }
                  })
                  .catch(() => {});
              }
            }
          } else if (event.type === 'titleChanged') {
            useTerminalStore.getState().setSessionTitle(response.sessionId, event.title ?? null);
          } else if (event.type === 'exited') {
            if (startupFallbackTimer !== null) {
              window.clearTimeout(startupFallbackTimer);
              startupFallbackTimer = null;
            }
            useTerminalStore.getState().markSessionExited(response.sessionId, event.exitCode);
          }
        },
      );

      if (pendingStartupCmd) {
        if (!waitForPrompt) {
          dispatchStartupIfNeeded(response.sessionId);
        } else {
          startupFallbackTimer = window.setTimeout(() => {
            dispatchStartupIfNeeded(response.sessionId);
          }, 2000);
        }
      }

      terminalPool.recordInitialSize(response.sessionId, DEFAULT_COLS, DEFAULT_ROWS);

      useTerminalStore.getState().registerSession({
        sessionId: response.sessionId,
        pid: response.pid,
        shellProfileId: resolvedProfileId,
        elevated: response.elevated,
        cwd: tab.path,
        paneId,
        tabId: tab.id,
        subscribed: true,
      });

      useLayoutStore
        .getState()
        .setTabTerminalSession(paneId, tab.id, response.sessionId, workspaceId);
    } catch (err) {
      const appErr =
        err && typeof err === 'object' && 'code' in err
          ? (err as { code?: string; detail?: string })
          : null;
      if (appErr?.code === 'UAC_CANCELLED') {
        setSpawnError(t('error.uacCancelled'));
      } else if (appErr?.code === 'ELEVATED_HELPER_UNAVAILABLE') {
        setSpawnError(appErr.detail ? `${t('error.elevatedHelperUnavailable')} (${appErr.detail})` : t('error.elevatedHelperUnavailable'));
      } else {
        setSpawnError(appErr?.detail ?? String(err));
      }
    } finally {
      spawningRef.current = false;
    }
  }, [
    api,
    isLiveBackend,
    paneId,
    resolvedProfileId,
    t,
    tab.elevated,
    tab.id,
    tab.path,
    tab.startupCommand,
    tab.startupCommandWaitForPrompt,
    workspaceId,
  ]);

  // Spawn real ConPTY session lazily when terminal tab has no live session yet.
  useEffect(() => {
    if (!isLiveBackend || activeSessionId !== null) {
      return;
    }
    void spawnSession();
  }, [activeSessionId, isLiveBackend, spawnSession]);

  // Re-attach to an existing persistent daemon session (e.g. after app restart or from tracker).
  useEffect(() => {
    if (!isLiveBackend || !activeSessionId || sessionMeta?.subscribed || attachingRef.current) {
      return;
    }
    attachingRef.current = true;
    const sessionId = activeSessionId;

    void api
      .terminalAttach(sessionId, (event) => {
        if (event.type === 'output') {
          terminalPool.writeOutput(sessionId, decodeBase64ToBytes(event.dataBase64));
        } else if (event.type === 'cwdChanged') {
          useTerminalStore.getState().setSessionCwd(sessionId, event.winPath);
          useLayoutStore.getState().setTabPathFromTerminal(paneId, tab.id, event.winPath, workspaceId);
        } else if (event.type === 'promptState') {
          const prevState = useTerminalStore.getState().sessions[sessionId]?.promptState;
          useTerminalStore.getState().setSessionPromptState(sessionId, event.state);
          if (prevState === 'executing' && event.state === 'idle') {
            useExplorerStore.getState().notifyGitStatusMayHaveChanged();
          }
        } else if (event.type === 'titleChanged') {
          useTerminalStore.getState().setSessionTitle(sessionId, event.title ?? null);
        } else if (event.type === 'exited') {
          useTerminalStore.getState().markSessionExited(sessionId, event.exitCode);
        }
      })
      .then((res) => {
        useTerminalStore.getState().registerSession({
          sessionId: res.session.sessionId,
          pid: res.session.pid,
          shellProfileId: res.session.shellProfileId,
          elevated: res.session.elevated,
          cwd: res.session.cwd,
          initialCwd: res.session.initialCwd,
          createdAtMs: res.session.createdAtMs,
          paneId,
          tabId: tab.id,
          title: res.session.title ?? null,
          attached: true,
          persistent: res.session.persistent,
          subscribed: true,
        });
        if (res.session.status === 'exited') {
          useTerminalStore
            .getState()
            .markSessionExited(res.session.sessionId, res.session.exitCode ?? null);
        }
        terminalPool.fit(sessionId);
      })
      .catch(() => {
        // Session no longer exists in daemon -> fall back to spawning a fresh session.
        useTerminalStore.getState().removeSession(sessionId);
        useLayoutStore
          .getState()
          .setTabTerminalSession(paneId, tab.id, `pending-${tab.id}`, workspaceId);
      })
      .finally(() => {
        attachingRef.current = false;
      });
  }, [activeSessionId, api, isLiveBackend, paneId, sessionMeta?.subscribed, tab.id, workspaceId]);

  // Mount pooled xterm.js instance into this pane and detach cleanly on hide/unmount.
  // When the parent workspace tab becomes inactive, detach immediately so WebGL contexts
  // are released under the 4-context budget while preserving scrollback & PTY state.
  useEffect(() => {
    const container = hostRef.current;
    if (!container || !activeSessionId || !isActiveWorkspace) {
      return;
    }

    const sendInput = (data: string) => {
      const layout = useLayoutStore.getState();
      if (layout.broadcastEnabled) {
        const termState = useTerminalStore.getState();
        const exitedIds = new Set(
          Object.values(termState.sessions)
            .filter((s) => s.status === 'exited')
            .map((s) => s.sessionId),
        );
        const targets = resolveBroadcastTargets(
          layout.root,
          layout.panes,
          layout.zoomedPaneId,
          layout.broadcastExcludedPaneIds,
          exitedIds,
        );
        const ids = targets.map((target) => target.sessionId);
        if (ids.length > 0) {
          void api.terminalWrite(ids, data);
        }
        return;
      }

      void api.terminalWrite([activeSessionId], data);
    };

    const sendResize = (cols: number, rows: number) => {
      if (cols > 0 && rows > 0) {
        void api.terminalResize(activeSessionId, cols, rows);
      }
    };

    terminalPool.mount(activeSessionId, container, {
      onData: sendInput,
      onResize: sendResize,
    });

    if (useLayoutStore.getState().focusedPaneId === paneId && useUiStore.getState().activeModal === null) {
      terminalPool.focus(activeSessionId);
    }

    let resizeTimer: number | null = null;
    let lastWidth = Math.round(container.clientWidth);
    let lastHeight = Math.round(container.clientHeight);
    const observer = new ResizeObserver(() => {
      const nextWidth = Math.round(container.clientWidth);
      const nextHeight = Math.round(container.clientHeight);
      if (nextWidth === 0 || nextHeight === 0) {
        return;
      }
      if (nextWidth === lastWidth && nextHeight === lastHeight) {
        return;
      }
      lastWidth = nextWidth;
      lastHeight = nextHeight;
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        terminalPool.fit(activeSessionId);
      }, 32);
    });
    observer.observe(container);

    return () => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      observer.disconnect();
      // Detach immediately releases WebGL context while keeping xterm scrollback alive.
      terminalPool.detach(activeSessionId);
    };
  }, [activeSessionId, api, isActiveWorkspace, paneId]);

  useEffect(() => {
    if (!isFocused || activeModal !== null) {
      return;
    }
    if (activeSessionId) {
      terminalPool.focus(activeSessionId);
    } else {
      paneRootRef.current?.focus({ preventScroll: true });
    }
  }, [activeModal, activeSessionId, isFocused]);

  const handleRestart = () => {
    if (activeSessionId) {
      void api.terminalKill(activeSessionId).catch(() => {});
      terminalPool.destroy(activeSessionId);
      useTerminalStore.getState().removeSession(activeSessionId);
    }
    useLayoutStore.getState().setTabTerminalSession(paneId, tab.id, `pending-${tab.id}`);
  };

  if (!isLiveBackend) {
    return (
      <div ref={paneRootRef} className="qt-terminal-notice" tabIndex={-1}>
        <span>{t('terminal.previewNotice')}</span>
      </div>
    );
  }

  return (
    <div
      ref={paneRootRef}
      className="qt-terminal-pane"
      tabIndex={-1}
      onPointerDown={() => {
        if (activeSessionId && !isFocused) {
          terminalPool.focus(activeSessionId);
        }
      }}
    >
      {isDropHover && <div className="qt-terminal-drop-badge">{t('terminal.dropHint')}</div>}
      {spawnError && (
        <div className="qt-terminal-banner qt-terminal-banner--error" role="alert">
          <span>{spawnError}</span>
          <button type="button" className="qt-terminal-banner__btn" onClick={handleRestart}>
            {t('terminal.restart')}
          </button>
        </div>
      )}

      {sessionMeta?.status === 'exited' && (
        <div className="qt-terminal-banner" role="status">
          <span>
            {sessionMeta.exitCode !== null
              ? t('terminal.exited', { code: sessionMeta.exitCode })
              : t('terminal.exitedUnknown')}
          </span>
          <button type="button" className="qt-terminal-banner__btn" onClick={handleRestart}>
            {t('terminal.restart')}
          </button>
        </div>
      )}

      {!activeSessionId && !spawnError && (
        <div className="qt-terminal-loading">{t('terminal.starting')}</div>
      )}

      <div ref={hostRef} className="qt-terminal-viewport" />
    </div>
  );
}
