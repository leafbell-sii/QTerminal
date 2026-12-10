import { useEffect, useMemo, useState } from 'react';
import { isTauriRuntime, tauriBackend } from '@/adapters/tauri/tauriBackend';
import { registerCoreCommands } from '@/app/commandRegistry';
import { attachKeybindingRouter } from '@/app/keybindingRouter';
import { WorkspaceModals } from '@/app/WorkspaceModals';
import type { BackendApi } from '@/contracts/backendApi';
import type { AppHealthDto } from '@/contracts/generated';
import { dispatchCommand } from '@/domain/commands';
import { isValidExplorerDropTarget, resolveExplorerDropOperation } from '@/domain/explorer';
import {
  buildPresetFromWorkspace,
  dtoToLayout,
  dtoToPanes,
  slugifyPresetId,
} from '@/domain/presets';
import { applyKeybindingOverrides, DEFAULT_KEYBINDINGS } from '@/domain/shortcuts';
import { formatBuildMode } from '@/domain/system/health';
import { resolveBroadcastTargets } from '@/domain/terminal';
import { DragGhostOverlay, ExplorerPane } from '@/features/explorer';
import { LayoutPickerDropdown, SplitTreeRenderer } from '@/features/layout';
import { ShellMenuPopover, TerminalPane, terminalPool } from '@/features/terminal';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { useExplorerStore } from '@/stores/explorerStore';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { usePresetStore } from '@/stores/presetStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import './App.css';

interface AppProps {
  backend?: BackendApi;
}

export function App({ backend = tauriBackend }: AppProps) {
  const locale = useSettingsStore((state) => state.locale);
  const theme = useSettingsStore((state) => state.theme);
  const density = useSettingsStore((state) => state.density);
  const settings = useSettingsStore((state) => state.settings);
  const keybindings = useSettingsStore((state) => state.keybindings);
  const fileColors = useSettingsStore((state) => state.fileColors);
  const isPortable = useSettingsStore((state) => state.isPortable);
  const toggleLocale = useSettingsStore((state) => state.toggleLocale);
  const toggleTheme = useSettingsStore((state) => state.toggleTheme);

  const presets = usePresetStore((state) => state.presets);
  const activePresetId = usePresetStore((state) => state.activePresetId);
  const openModal = useUiStore((state) => state.openModal);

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
    document.documentElement.style.setProperty('--font-ui', settings.font.uiFamily);
    document.documentElement.style.setProperty('--font-mono', settings.font.terminalFamily);
    document.documentElement.style.setProperty('--font-ui-size', `${settings.font.uiSizePx}px`);
  }, [theme, density, locale, settings.font]);

  useEffect(() => {
    useExplorerStore.getState().setColorRules(fileColors.rules);
    useExplorerStore.getState().setEnableFileColorCoding(settings.explorer.enableFileColorCoding);
    useExplorerStore.getState().setFavorites(settings.explorer.favorites);
  }, [fileColors.rules, settings.explorer.enableFileColorCoding, settings.explorer.favorites]);

  const effectiveBindings = useMemo(
    () => applyKeybindingOverrides(DEFAULT_KEYBINDINGS, keybindings.overrides),
    [keybindings.overrides],
  );

  useEffect(() => {
    const detachKeybindings = attachKeybindingRouter(effectiveBindings);
    return detachKeybindings;
  }, [effectiveBindings]);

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
      onCopyTerminal: (sessionId) => {
        terminalPool.copySelection(sessionId);
      },
      onPasteTerminal: (sessionId) => {
        void terminalPool.pasteFromClipboard(sessionId);
      },
    });
    return unregisterCommands;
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
      .onExternalAppStatusChanged((evt) => {
        if (!active) return;
        usePresetStore.getState().applyProcessStatusEvent(evt);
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
          useUiStore.getState().setExternalDropHover({ paneId: null, folderRowPath: null });
          return;
        }
        const hitEl = document.elementFromPoint(evt.x, evt.y);
        const paneEl = hitEl?.closest<HTMLElement>('[data-pane-id]');
        const targetPaneId = paneEl?.dataset.paneId ?? null;
        const folderEl = hitEl?.closest<HTMLElement>('[data-folder-path]');
        const folderRowPath = folderEl?.dataset.folderPath ?? null;

        if (evt.type !== 'drop') {
          useUiStore.getState().setExternalDropHover({
            paneId: targetPaneId,
            folderRowPath,
          });
          return;
        }

        useUiStore.getState().setExternalDropHover({ paneId: null, folderRowPath: null });
        if (!targetPaneId || evt.paths.length === 0) return;

        const pane = useLayoutStore.getState().panes[targetPaneId];
        const activeTab = getActiveTab(pane);
        if (!activeTab) return;

        if (activeTab.activeView === 'terminal') {
          dispatchCommand('terminal.insertPaths', { paneId: targetPaneId, paths: evt.paths });
          return;
        }

        const favEl = hitEl?.closest<HTMLElement>('[data-favorite-path]');
        const crumbEl = hitEl?.closest<HTMLElement>('[data-crumb-path]');
        const destDir =
          favEl?.dataset.favoritePath ??
          crumbEl?.dataset.crumbPath ??
          folderRowPath ??
          activeTab.path;
        const op = resolveExplorerDropOperation(evt.paths, destDir, {
          ctrlKey: false,
          shiftKey: false,
        });
        if (!isValidExplorerDropTarget(evt.paths, destDir, op)) return;

        const run =
          op === 'move'
            ? backend.explorerMoveItems(evt.paths, destDir, 'rename')
            : backend.explorerCopyItems(evt.paths, destDir, 'rename');
        void run
          .then(() => {
            useExplorerStore.getState().notifyDirsChanged([destDir]);
          })
          .catch((err) => {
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

    backend
      .settingsLoadAll()
      .then((bundle) => {
        if (!active) return;
        useSettingsStore.getState().hydrateBundle(bundle);
        if (bundle.settings.startup.restoreLastSession && bundle.session) {
          useLayoutStore.getState().restoreWorkspaceSnapshot({
            root: dtoToLayout(bundle.session.layout),
            panes: dtoToPanes(bundle.session.panes, { runStartupCommands: false }),
            focusedPaneId: bundle.session.activePaneId,
            zoomedPaneId: bundle.session.zoomedPaneId,
          });
          usePresetStore.getState().setActivePresetId(bundle.session.activePresetId);
        }
      })
      .catch(() => {});

    backend
      .presetList()
      .then((list) => {
        if (active) usePresetStore.getState().setPresets(list);
      })
      .catch(() => {});

    backend
      .externalAppListTracked()
      .then((list) => {
        if (active) usePresetStore.getState().setTrackedProcesses(list);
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

          <LayoutPickerDropdown activeTemplate={activeTemplate} t={t} />
        </div>

        <div className="app-toolbar__actions">
          <button
            type="button"
            className="app-toolbar__button"
            onClick={() => openModal('command_palette')}
          >
            {t('toolbar.commandPalette')}
          </button>
          <button
            type="button"
            className="app-toolbar__button"
            onClick={() => {
              const layout = useLayoutStore.getState();
              const draft = buildPresetFromWorkspace({
                id: slugifyPresetId(`workspace-${Date.now().toString(36).slice(-4)}`),
                name: 'New Workspace Preset',
                description: '',
                trustedStartupCommands: true,
                root: layout.root,
                panes: layout.panes,
                externalApps: [],
              });
              usePresetStore.getState().setEditingPreset(draft);
              openModal('preset_editor');
            }}
          >
            {t('toolbar.savePreset')}
          </button>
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
          <button
            type="button"
            className="app-toolbar__button"
            onClick={() => openModal('settings')}
          >
            {t('toolbar.settings')}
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
          {activePresetId && (
            <span>
              {t('status.activePreset', {
                name: presets.find((p) => p.id === activePresetId)?.name ?? activePresetId,
              })}
            </span>
          )}
          {isPortable && <span>{t('status.portable')}</span>}
          <span>{t('status.bgTerminals', { count: terminalCount })}</span>
          <span>{t('pane.toggleModeHint')}</span>
        </div>
      </footer>
      <WorkspaceModals t={t} />
      <DragGhostOverlay t={t} />
      </div>
    </BackendProvider>
  );
}

export default App;
