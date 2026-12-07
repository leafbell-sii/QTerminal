import { useEffect, useMemo, useState } from 'react';
import { isTauriRuntime, tauriBackend } from '@/adapters/tauri/tauriBackend';
import { registerCoreCommands } from '@/app/commandRegistry';
import { attachKeybindingRouter } from '@/app/keybindingRouter';
import type { BackendApi } from '@/contracts/backendApi';
import type { AppHealthDto } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import { isValidExplorerDropTarget, resolveExplorerDropOperation } from '@/domain/explorer';
import { LAYOUT_TEMPLATE_IDS, type LayoutTemplateId } from '@/domain/layout';
import { formatBuildMode } from '@/domain/system/health';
import { resolveBroadcastTargets } from '@/domain/terminal';
import { ExplorerPane } from '@/features/explorer';
import { SplitTreeRenderer } from '@/features/layout';
import { ShellMenuPopover, TerminalPane, terminalPool } from '@/features/terminal';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator, type TranslationKey } from '@/shared/i18n';
import { useExplorerStore } from '@/stores/explorerStore';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import './App.css';

interface AppProps {
  backend?: BackendApi;
}

const TEMPLATE_LABEL_KEYS: Record<LayoutTemplateId, TranslationKey> = {
  quad_2x2: 'layout.quad_2x2',
  dual_horizontal: 'layout.dual_horizontal',
  dual_vertical: 'layout.dual_vertical',
  triple_top2_bottom1: 'layout.triple_top2_bottom1',
  triple_left1_right2: 'layout.triple_left1_right2',
};

export function App({ backend = tauriBackend }: AppProps) {
  const locale = useSettingsStore((state) => state.locale);
  const theme = useSettingsStore((state) => state.theme);
  const density = useSettingsStore((state) => state.density);
  const toggleLocale = useSettingsStore((state) => state.toggleLocale);
  const toggleTheme = useSettingsStore((state) => state.toggleTheme);

  const root = useLayoutStore((state) => state.root);
  const activeTemplate = useLayoutStore((state) => state.activeTemplate);
  const broadcastEnabled = useLayoutStore((state) => state.broadcastEnabled);
  const zoomedPaneId = useLayoutStore((state) => state.zoomedPaneId);
  const panes = useLayoutStore((state) => state.panes);
  const terminalSessions = useTerminalStore((state) => state.sessions);
  const broadcastExcludedPaneIds = useTerminalStore((state) => state.broadcastExcludedPaneIds);
  const noticeBanner = useUiStore((state) => state.noticeBanner);
  const setNoticeBanner = useUiStore((state) => state.setNoticeBanner);

  const [health, setHealth] = useState<AppHealthDto | null>(null);
  const [checkedBackend, setCheckedBackend] = useState(false);

  const t = useMemo(() => createTranslator(locale), [locale]);

  const terminalCount = useMemo(() => {
    let count = 0;
    for (const pane of Object.values(panes)) {
      for (const tab of pane.tabs) {
        if (tab.terminalSessionId !== null) {
          count += 1;
        }
      }
    }
    return count;
  }, [panes]);

  const broadcastTargetCount = useMemo(() => {
    const exitedIds = new Set(
      Object.values(terminalSessions)
        .filter((s) => s.status === 'exited')
        .map((s) => s.sessionId),
    );
    return resolveBroadcastTargets(
      root,
      panes,
      zoomedPaneId,
      broadcastExcludedPaneIds,
      exitedIds,
    ).length;
  }, [broadcastExcludedPaneIds, panes, root, terminalSessions, zoomedPaneId]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.density = density;
    document.documentElement.lang = locale;
  }, [theme, density, locale]);

  useEffect(() => {
    const unregisterCommands = registerCoreCommands({
      onTerminateSession: (sessionId) => {
        void backend.terminalKill(sessionId).catch(() => {});
        terminalPool.destroy(sessionId);
        useTerminalStore.getState().removeSession(sessionId);
      },
      onSyncPending: (paneId, tabId, sessionId, targetPath) => {
        void backend
          .terminalSyncCd(sessionId, targetPath, false)
          .then((res) => {
            if (res.applied) {
              useLayoutStore.getState().setTabPendingSyncPath(paneId, tabId, null);
            }
          })
          .catch(() => {});
      },
      onInsertPaths: (sessionId, paths) => {
        void backend
          .terminalFormatDropPaths(sessionId, paths)
          .then((res) => {
            if (res.escapedText) {
              return backend.terminalWrite([sessionId], res.escapedText);
            }
            return undefined;
          })
          .then(() => {
            terminalPool.focus(sessionId);
          })
          .catch(() => {});
      },
    });
    const detachKeybindings = attachKeybindingRouter();
    return () => {
      detachKeybindings();
      unregisterCommands();
    };
  }, [backend]);

  // Listen for elevated helper disconnection and external Windows Explorer Drag & Drop.
  useEffect(() => {
    if (!isTauriRuntime() && backend === tauriBackend) {
      return;
    }
    let active = true;
    const unlisteners: Array<() => void> = [];

    void backend
      .onElevatedHelperDisconnected((evt) => {
        if (!active) return;
        useUiStore.getState().setNoticeBanner({
          kind: 'error',
          message: t('terminal.helperDisconnected', { count: evt.affectedSessionIds.length }),
        });
      })
      .then((unsub) => {
        if (active) unlisteners.push(unsub);
        else unsub();
      })
      .catch(() => {});

    void backend
      .onExternalDragDrop((evt) => {
        if (!active) return;
        if (evt.type === 'leave') {
          useUiStore.getState().setDropHoverPaneId(null);
          return;
        }
        const hitEl = document.elementFromPoint(evt.x, evt.y);
        const paneEl = hitEl?.closest<HTMLElement>('[data-pane-id]');
        const targetPaneId = paneEl?.dataset.paneId ?? null;

        if (evt.type !== 'drop') {
          useUiStore.getState().setDropHoverPaneId(targetPaneId);
          return;
        }

        useUiStore.getState().setDropHoverPaneId(null);
        if (!targetPaneId || evt.paths.length === 0) return;

        const pane = useLayoutStore.getState().panes[targetPaneId];
        const activeTab = getActiveTab(pane);
        if (!activeTab) return;

        if (activeTab.activeView === 'terminal') {
          dispatchCommand('terminal.insertPaths', { paneId: targetPaneId, paths: evt.paths });
          return;
        }

        const folderEl = hitEl?.closest<HTMLElement>('[data-folder-path]');
        const destDir = folderEl?.dataset.folderPath ?? activeTab.path;
        const op = resolveExplorerDropOperation(evt.paths, destDir, {
          ctrlKey: false,
          shiftKey: false,
        });
        if (!isValidExplorerDropTarget(evt.paths, destDir, op)) return;

        const run =
          op === 'move'
            ? backend.explorerMoveItems(evt.paths, destDir, 'rename')
            : backend.explorerCopyItems(evt.paths, destDir, 'rename');
        void run.catch((err) => {
          useUiStore.getState().setNoticeBanner({
            kind: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        });
      })
      .then((unsub) => {
        if (active) unlisteners.push(unsub);
        else unsub();
      })
      .catch(() => {});

    return () => {
      active = false;
      for (const unsub of unlisteners) {
        unsub();
      }
    };
  }, [backend, t]);

  useEffect(() => {
    let active = true;
    if (!isTauriRuntime() && backend === tauriBackend) {
      setCheckedBackend(true);
      return;
    }

    backend
      .getSystemHealth()
      .then((result) => {
        if (active) {
          setHealth(result);
          setCheckedBackend(true);
        }
      })
      .catch(() => {
        if (active) {
          setCheckedBackend(true);
        }
      });

    backend
      .explorerListDrives()
      .then((drives) => {
        if (active) {
          useExplorerStore.getState().setDrives(drives);
        }
      })
      .catch(() => {});

    backend
      .shellListProfiles()
      .then((profiles) => {
        if (active) {
          useTerminalStore.getState().setProfiles(profiles);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [backend]);

  const isLiveBackend = Boolean(health);

  const statusText = !checkedBackend
    ? t('status.loading')
    : health
      ? t('status.backendConnected', {
          version: `${health.appVersion}-${formatBuildMode(health)}`,
          platform: health.platform,
        })
      : t('status.backendOffline');

  return (
    <BackendProvider api={backend} isLiveBackend={isLiveBackend}>
      <div className="app-shell">
      <header className="app-toolbar">
        <div className="app-toolbar__left">
          <span className="app-toolbar__brand">{t('app.title')}</span>

          <div className="app-toolbar__group" role="group" aria-label="Layout templates">
            {LAYOUT_TEMPLATE_IDS.map((templateId) => (
              <button
                key={templateId}
                type="button"
                className={`app-toolbar__button ${
                  activeTemplate === templateId ? 'app-toolbar__button--active' : ''
                }`}
                onClick={() => dispatchCommand('layout.applyTemplate', { template: templateId })}
              >
                {t(TEMPLATE_LABEL_KEYS[templateId])}
              </button>
            ))}
          </div>
        </div>

        <div className="app-toolbar__actions">
          <button
            type="button"
            className={`app-toolbar__button ${
              broadcastEnabled ? 'app-toolbar__button--danger' : ''
            }`}
            onClick={() => dispatchCommand('terminal.toggleBroadcast')}
          >
            {t('toolbar.broadcast')}
          </button>
          <button type="button" className="app-toolbar__button" onClick={toggleTheme}>
            {theme === 'dark' ? t('toolbar.themeDark') : t('toolbar.themeLight')}
          </button>
          <button type="button" className="app-toolbar__button" onClick={toggleLocale}>
            {t('toolbar.localeToggle')}
          </button>
        </div>
      </header>

      {broadcastEnabled && (
        <div className="app-broadcast-banner" role="alert">
          {t('broadcast.banner', { count: broadcastTargetCount })}
        </div>
      )}

      {noticeBanner && (
        <div
          className={`app-notice-banner ${
            noticeBanner.kind === 'error' ? 'app-notice-banner--error' : ''
          }`}
          role="status"
        >
          <span>{noticeBanner.message}</span>
          <button
            type="button"
            className="app-notice-banner__close"
            onClick={() => setNoticeBanner(null)}
          >
            ✕
          </button>
        </div>
      )}

      <main className="app-workspace">
        <SplitTreeRenderer
          t={t}
          renderPaneBody={(paneId, tab) => (
            <>
              {tab.activeView === 'explorer' ? (
                <ExplorerPane paneId={paneId} tab={tab} t={t} />
              ) : (
                <TerminalPane paneId={paneId} tab={tab} t={t} />
              )}
              <ShellMenuPopover paneId={paneId} tab={tab} t={t} />
            </>
          )}
        />
      </main>

      <footer className="app-statusbar">
        <span>{statusText}</span>
        <div className="app-statusbar__right">
          <span>{t('status.bgTerminals', { count: terminalCount })}</span>
          <span>{t('pane.toggleModeHint')}</span>
        </div>
      </footer>
      </div>
    </BackendProvider>
  );
}

export default App;
