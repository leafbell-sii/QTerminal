import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PaneId, PaneTab } from '@/domain/layout';
import { resolveBroadcastTargets } from '@/domain/terminal';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { decodeBase64ToBytes } from '@/shared/utils/base64';
import { useLayoutStore } from '@/stores/layoutStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { terminalPool } from './TerminalInstancePool';
import './terminal.css';

const INTERNAL_DRAG_MIME = 'application/x-qterminal-paths';

interface TerminalPaneProps {
  paneId: PaneId;
  tab: PaneTab;
  t: Translator;
}

const DEFAULT_COLS = 100;
const DEFAULT_ROWS = 28;

export function TerminalPane({ paneId, tab, t }: TerminalPaneProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const spawningRef = useRef(false);
  const [spawnError, setSpawnError] = useState<string | null>(null);

  const focusedPaneId = useLayoutStore((state) => state.focusedPaneId);
  const theme = useSettingsStore((state) => state.theme);
  const profiles = useTerminalStore((state) => state.profiles);
  const sessionMeta = useTerminalStore((state) =>
    tab.terminalSessionId ? state.sessions[tab.terminalSessionId] : undefined,
  );

  const isFocused = focusedPaneId === paneId;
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
            useLayoutStore.getState().setTabPathFromTerminal(paneId, tab.id, event.winPath);
          } else if (event.type === 'promptState') {
            useTerminalStore.getState().setSessionPromptState(response.sessionId, event.state);
            if (event.state === 'idle') {
              dispatchStartupIfNeeded(response.sessionId);
              const latestTab = useLayoutStore
                .getState()
                .panes[paneId]?.tabs.find((item) => item.id === tab.id);
              if (latestTab && !latestTab.syncLocked && latestTab.pendingSyncPath) {
                const pendingPath = latestTab.pendingSyncPath;
                void api
                  .terminalSyncCd(response.sessionId, pendingPath, false)
                  .then((syncRes) => {
                    if (syncRes.applied) {
                      useLayoutStore
                        .getState()
                        .setTabPendingSyncPath(paneId, tab.id, null);
                    }
                  })
                  .catch(() => {});
              }
            }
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

      useTerminalStore.getState().registerSession({
        sessionId: response.sessionId,
        pid: response.pid,
        shellProfileId: resolvedProfileId,
        elevated: response.elevated,
      });

      useLayoutStore.getState().setTabTerminalSession(paneId, tab.id, response.sessionId);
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
  ]);

  // Spawn real ConPTY session lazily when terminal tab has no live session yet.
  useEffect(() => {
    if (!isLiveBackend || activeSessionId !== null) {
      return;
    }
    void spawnSession();
  }, [activeSessionId, isLiveBackend, spawnSession]);

  // Mount pooled xterm.js instance into this pane and detach cleanly on hide/unmount.
  useEffect(() => {
    const container = hostRef.current;
    if (!container || !activeSessionId) {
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
          termState.broadcastExcludedPaneIds,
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

    const fitted = terminalPool.fit(activeSessionId);
    if (fitted) {
      sendResize(fitted.cols, fitted.rows);
    }

    if (useLayoutStore.getState().focusedPaneId === paneId) {
      terminalPool.focus(activeSessionId);
    }

    let resizeTimer: number | null = null;
    const observer = new ResizeObserver(() => {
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
  }, [activeSessionId, api, paneId]);

  useEffect(() => {
    if (isFocused && activeSessionId) {
      terminalPool.focus(activeSessionId);
    }
  }, [activeSessionId, isFocused]);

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
      <div className="qt-terminal-notice">
        <span>{t('terminal.previewNotice')}</span>
      </div>
    );
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    const hasInternal =
      event.dataTransfer.types.includes(INTERNAL_DRAG_MIME) ||
      useUiStore.getState().internalDragPaths !== null;
    if (!hasInternal || !activeSessionId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    useUiStore.getState().setDropHoverPaneId(paneId);
  };

  const handleDragLeave = () => {
    if (useUiStore.getState().dropHoverPaneId === paneId) {
      useUiStore.getState().setDropHoverPaneId(null);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    useUiStore.getState().setDropHoverPaneId(null);
    if (!activeSessionId) return;

    let droppedPaths: string[] = [];
    const raw = event.dataTransfer.getData(INTERNAL_DRAG_MIME);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          droppedPaths = parsed.filter((p): p is string => typeof p === 'string');
        }
      } catch {
        // Fallback to uiStore internalDragPaths
      }
    }
    if (droppedPaths.length === 0) {
      droppedPaths = useUiStore.getState().internalDragPaths ?? [];
    }
    useUiStore.getState().setInternalDragPaths(null);

    if (droppedPaths.length === 0) return;
    void api
      .terminalFormatDropPaths(activeSessionId, droppedPaths)
      .then((res) => {
        if (res.escapedText) {
          return api.terminalWrite([activeSessionId], res.escapedText);
        }
        return undefined;
      })
      .then(() => {
        terminalPool.focus(activeSessionId);
      })
      .catch(() => {});
  };

  return (
    <div
      className="qt-terminal-pane"
      onPointerDown={() => activeSessionId && terminalPool.focus(activeSessionId)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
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
