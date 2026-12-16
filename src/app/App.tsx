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
  dtoToLayout,
  dtoToPanes,
} from '@/domain/presets';
import { applyKeybindingOverrides, DEFAULT_KEYBINDINGS } from '@/domain/shortcuts';
import { formatBuildMode } from '@/domain/system/health';
import {
  findWorkspaceLocationForSession,
  formatTerminalNotificationText,
  isSessionCurrentlyVisibleAndFocused,
  resolveBroadcastTargets,
  shouldEmitTerminalNotification,
} from '@/domain/terminal';
import {
  findTabAcrossWorkspaces,
  reconcilePersistedSessionsAcrossWorkspaces,
} from '@/domain/workspace';
import { DragGhostOverlay, ExplorerPane } from '@/features/explorer';
import { LayoutPickerDropdown, SplitTreeRenderer } from '@/features/layout';
import { SessionListPane } from '@/features/sessions';
import { ShellMenuPopover, TerminalPane, terminalPool } from '@/features/terminal';
import { AppTitleBar } from '@/features/workspace';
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

  const presets = usePresetStore((state) => state.presets);
  const openModal = useUiStore((state) => state.openModal);

  const workspaces = useLayoutStore((state) => state.workspaces);
  const activeWorkspaceId = useLayoutStore((state) => state.activeWorkspaceId);
  const root = useLayoutStore((state) => state.root);
  const broadcastEnabled = useLayoutStore((state) => state.broadcastEnabled);
  const zoomedPaneId = useLayoutStore((state) => state.zoomedPaneId);
  const panes = useLayoutStore((state) => state.panes);
  const broadcastExcludedPaneIds = useLayoutStore((state) => state.broadcastExcludedPaneIds);
  const activePresetId = useLayoutStore((state) => state.activePresetId);
  const terminalSessions = useTerminalStore((state) => state.sessions);
  const activeToast = useTerminalStore((state) => state.activeToast);
  const preventSleepSessionIds = useTerminalStore((state) => state.preventSleepSessionIds);
  const focusedPaneId = useLayoutStore((state) => state.focusedPaneId);
  const noticeBanner = useUiStore((state) => state.noticeBanner);
  const setNoticeBanner = useUiStore((state) => state.setNoticeBanner);

  const [health, setHealth] = useState<AppHealthDto | null>(null);
  const [checkedBackend, setCheckedBackend] = useState(false);

  const t = useMemo(() => createTranslator(locale), [locale]);

  const { terminalCount, detachedCount } = useMemo(() => {
    const trackedList = Object.values(terminalSessions);
    if (trackedList.length > 0) {
      let running = 0;
      let detached = 0;
      for (const s of trackedList) {
        if (s.status === 'running') {
          running += 1;
        }
        if (findTabAcrossWorkspaces(workspaces, s.sessionId) === null) {
          detached += 1;
        }
      }
      return { terminalCount: running, detachedCount: detached };
    }
    let count = 0;
    for (const ws of workspaces) {
      for (const pane of Object.values(ws.panes)) {
        for (const tab of pane.tabs) {
          if (tab.terminalSessionId !== null) {
            count += 1;
          }
        }
      }
    }
    return { terminalCount: count, detachedCount: 0 };
  }, [terminalSessions, workspaces]);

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
    const explorer = useExplorerStore.getState();
    explorer.setColorRules(fileColors.rules);
    explorer.setEnableFileColorCoding(settings.explorer.enableFileColorCoding);
    explorer.setFavorites(settings.explorer.favorites);
    explorer.setPrioritizePinnedItems(settings.explorer.prioritizePinnedItems ?? true);
    explorer.setPinnedItemsByDir(settings.explorer.pinnedItemsByDir ?? {});
    explorer.setDefaultSort(
      settings.explorer.defaultSortField ?? 'name',
      settings.explorer.defaultSortOrder ?? 'asc',
    );
    explorer.setFoldersFirst(settings.explorer.foldersFirst ?? true);
    explorer.setSortByDir(settings.explorer.sortByDir ?? {});
    explorer.setDefaultViewMode(settings.explorer.defaultViewMode ?? 'details');
    explorer.setViewModeByDir(settings.explorer.viewModeByDir ?? {});
  }, [
    fileColors.rules,
    settings.explorer.defaultSortField,
    settings.explorer.defaultSortOrder,
    settings.explorer.defaultViewMode,
    settings.explorer.enableFileColorCoding,
    settings.explorer.favorites,
    settings.explorer.foldersFirst,
    settings.explorer.pinnedItemsByDir,
    settings.explorer.prioritizePinnedItems,
    settings.explorer.sortByDir,
    settings.explorer.viewModeByDir,
  ]);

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
      onTogglePreventSleep: (sessionId) => {
        const currentIds = useTerminalStore.getState().preventSleepSessionIds;
        const nextEnabled = !currentIds.includes(sessionId);
        if (backend.systemSetSessionPreventSleep) {
          void backend
            .systemSetSessionPreventSleep(sessionId, nextEnabled)
            .then((dto) => {
              useTerminalStore.getState().setPreventSleepSessionIds(dto.sessionIds);
            })
            .catch(() => {});
        } else {
          const next = nextEnabled
            ? [...currentIds, sessionId]
            : currentIds.filter((id) => id !== sessionId);
          useTerminalStore.getState().setPreventSleepSessionIds(next);
        }
      },
      onPopoutToWindowsTerminal: (sessionId) => {
        if (!backend.terminalPopoutWt) return;
        const termState = useTerminalStore.getState();
        const sessionMeta = termState.sessions[sessionId];
        const layout = useLayoutStore.getState();
        const bound = findTabAcrossWorkspaces(layout.workspaces, sessionId);
        const boundTab = bound
          ? layout.workspaces
              .find((w) => w.id === bound.workspaceId)
              ?.panes[bound.paneId]?.tabs.find((item) => item.id === bound.tabId)
          : undefined;
        const title =
          boundTab?.customTitle?.trim() || sessionMeta?.title?.trim() || 'Terminal';

        void backend
          .terminalPopoutWt(sessionId, title)
          .then(() => {
            terminalPool.destroy(sessionId);
            useTerminalStore.getState().markSubscribed(sessionId, false);
            if (bound) {
              useLayoutStore
                .getState()
                .clearTabTerminalSession(
                  bound.paneId,
                  bound.tabId,
                  boundTab?.activeView === 'terminal',
                  bound.workspaceId,
                );
            }
            useUiStore.getState().setNoticeBanner({
              kind: 'info',
              message: t('terminal.popoutWtSuccess'),
            });
          })
          .catch((err) => {
            const detail =
              err && typeof err === 'object' && 'detail' in err
                ? String((err as { detail?: string }).detail ?? err)
                : String(err);
            useUiStore.getState().setNoticeBanner({
              kind: 'error',
              message: `${t('terminal.popoutWtFailed')} (${detail})`,
            });
          });
      },
    });
    return unregisterCommands;
  }, [backend, t]);

  // Clear unread completion notification when the user focuses that terminal tab.
  useEffect(() => {
    const activePane = panes[focusedPaneId];
    const activeTab = getActiveTab(activePane);
    if (activeTab?.activeView === 'terminal' && activeTab.terminalSessionId) {
      useTerminalStore.getState().clearSessionNotification(activeTab.terminalSessionId);
    }
  }, [activeWorkspaceId, focusedPaneId, panes]);

  // Auto-dismiss in-app terminal notification toast after 5 seconds.
  useEffect(() => {
    if (!activeToast) return;
    const toastId = activeToast.id;
    const timer = window.setTimeout(() => {
      useTerminalStore.getState().dismissToast(toastId);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [activeToast]);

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
      .onTerminalSessionsChanged((evt) => {
        if (!active) return;
        useTerminalStore.getState().syncFromBackendSessions(evt.sessions);
      })
      .then((unsub) => {
        if (active) unlisteners.push(unsub);
        else unsub();
      })
      .catch(() => {});

    void backend
      .onWindowConfirmCloseElevated(() => {
        if (!active) return;
        useUiStore.getState().openModal('confirm_close_elevated');
      })
      .then((unsub) => {
        if (active) unlisteners.push(unsub);
        else unsub();
      })
      .catch(() => {});

    const focusTerminalSession = (sessionId: string) => {
      const layout = useLayoutStore.getState();
      const loc = findWorkspaceLocationForSession(layout.workspaces, sessionId);
      if (loc) {
        layout.setPaneKind('normal', loc.paneId, loc.workspaceId);
        layout.selectTab(loc.paneId, loc.tabId, loc.workspaceId);
        const ws = useLayoutStore
          .getState()
          .workspaces.find((w) => w.id === loc.workspaceId);
        const tab = ws?.panes[loc.paneId]?.tabs.find((item) => item.id === loc.tabId);
        if (tab && tab.activeView !== 'terminal') {
          useLayoutStore.getState().togglePaneMode(loc.paneId);
        }
        useTerminalStore.getState().clearSessionNotification(sessionId);
        terminalPool.focus(sessionId);
      } else {
        useUiStore.getState().openModal('background_terminals');
      }
    };

    if (backend.onTerminalNotification) {
      void backend
        .onTerminalNotification((evt) => {
          if (!active) return;
          const currentSettings = useSettingsStore.getState().settings;
          if (!shouldEmitTerminalNotification(evt, currentSettings.terminal)) {
            return;
          }
          const layout = useLayoutStore.getState();
          const windowFocused = document.hasFocus();
          if (
            isSessionCurrentlyVisibleAndFocused({
              sessionId: evt.sessionId,
              windowFocused,
              activeWorkspaceId: layout.activeWorkspaceId,
              focusedPaneId: layout.focusedPaneId,
              workspaces: layout.workspaces,
            })
          ) {
            return;
          }
          const copy = formatTerminalNotificationText(evt, currentSettings.locale);
          useTerminalStore.getState().recordNotification(evt, {
            sessionId: evt.sessionId,
            title: copy.title,
            body: copy.body,
          });
          if (currentSettings.terminal.notifyDesktopToast && backend.systemNotifyDesktop) {
            void backend
              .systemNotifyDesktop({
                sessionId: evt.sessionId,
                title: copy.title,
                body: copy.body,
                flashTaskbar: !windowFocused,
              })
              .catch(() => {});
          }
        })
        .then((unsub) => {
          if (active) unlisteners.push(unsub);
          else unsub();
        })
        .catch(() => {});
    }

    if (backend.onTerminalFocusSession) {
      void backend
        .onTerminalFocusSession((sessionId) => {
          if (!active) return;
          focusTerminalSession(sessionId);
        })
        .then((unsub) => {
          if (active) unlisteners.push(unsub);
          else unsub();
        })
        .catch(() => {});
    }

    if (backend.onSleepPreventionChanged) {
      void backend
        .onSleepPreventionChanged((sleepState) => {
          if (!active) return;
          useTerminalStore.getState().setPreventSleepSessionIds(sleepState.sessionIds);
        })
        .then((unsub) => {
          if (active) unlisteners.push(unsub);
          else unsub();
        })
        .catch(() => {});
    }

    if (backend.systemGetSleepPreventionState) {
      void backend
        .systemGetSleepPreventionState()
        .then((sleepState) => {
          if (active) {
            useTerminalStore.getState().setPreventSleepSessionIds(sleepState.sessionIds);
          }
        })
        .catch(() => {});
    }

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
        if (pane?.kind === 'session_list') return;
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
        useExplorerStore
          .getState()
          .setKnownDownloadsPath(bundle.knownFolders?.downloads ?? null);
        if (
          bundle.settings.startup.restoreLastSession &&
          bundle.session &&
          bundle.session.workspaces.length > 0
        ) {
          useLayoutStore.getState().restoreAllWorkspacesSnapshot({
            workspaces: bundle.session.workspaces.map((wsDto) => ({
              id: wsDto.id,
              name: wsDto.name,
              root: dtoToLayout(wsDto.layout),
              panes: dtoToPanes(wsDto.panes, { runStartupCommands: false }),
              focusedPaneId: wsDto.activePaneId,
              zoomedPaneId: wsDto.zoomedPaneId,
              activePresetId: wsDto.activePresetId,
            })),
            activeWorkspaceId: bundle.session.activeWorkspaceId,
          });
          const activeWs = useLayoutStore.getState();
          usePresetStore.getState().setActivePresetId(activeWs.activePresetId);
        }
        return backend.terminalListSessions();
      })
      .then((persistedSessions) => {
        if (!active || !persistedSessions) return;
        useTerminalStore.getState().syncFromBackendSessions(persistedSessions);
        if (persistedSessions.length > 0) {
          const layout = useLayoutStore.getState();
          const reconciled = reconcilePersistedSessionsAcrossWorkspaces(
            layout.workspaces,
            persistedSessions,
          );
          for (const binding of reconciled.bindings) {
            layout.attachSessionToTab(
              binding.paneId,
              binding.tabId,
              binding.sessionId,
              binding.cwd,
              binding.workspaceId,
            );
          }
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
      <AppTitleBar
        leftSlot={<LayoutPickerDropdown root={root} t={t} />}
        t={t}
      />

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
        {workspaces.map((ws) => {
          const isActiveWs = ws.id === activeWorkspaceId;
          return (
            <div
              key={ws.id}
              className={`app-workspace__layer ${isActiveWs ? '' : 'app-workspace__layer--hidden'}`}
              data-workspace-id={ws.id}
              aria-hidden={!isActiveWs}
            >
              <SplitTreeRenderer
                workspaceId={ws.id}
                isActiveWorkspace={isActiveWs}
                t={t}
                renderSessionListPane={(paneId, paneIndex, isZoomed, onHeaderContextMenu) => (
                  <SessionListPane
                    paneId={paneId}
                    paneIndex={paneIndex}
                    isZoomed={isZoomed}
                    onHeaderContextMenu={onHeaderContextMenu}
                    onFocusTerminalSession={(sessionId) => terminalPool.focus(sessionId)}
                    onDestroyTerminalPoolSession={(sessionId) => terminalPool.destroy(sessionId)}
                    t={t}
                  />
                )}
                renderPaneBody={(paneId, tab) => (
                  <>
                    {tab.activeView === 'explorer' ? (
                      <ExplorerPane
                        workspaceId={ws.id}
                        isActiveWorkspace={isActiveWs}
                        paneId={paneId}
                        tab={tab}
                        t={t}
                      />
                    ) : (
                      <TerminalPane
                        workspaceId={ws.id}
                        isActiveWorkspace={isActiveWs}
                        paneId={paneId}
                        tab={tab}
                        t={t}
                      />
                    )}
                    {isActiveWs && <ShellMenuPopover paneId={paneId} tab={tab} t={t} />}
                  </>
                )}
              />
            </div>
          );
        })}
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
          {preventSleepSessionIds.length > 0 && (
            <button
              type="button"
              className="app-statusbar__btn app-statusbar__btn--awake"
              title={t('terminal.preventSleepStatusHint', {
                count: preventSleepSessionIds.length,
              })}
              onClick={() => dispatchCommand('terminal.openBackgroundManager')}
            >
              ☀ {t('terminal.preventSleepStatus', { count: preventSleepSessionIds.length })}
            </button>
          )}
          {isPortable && <span>{t('status.portable')}</span>}
          <button
            type="button"
            className={`app-statusbar__btn ${
              detachedCount > 0 ? 'app-statusbar__btn--highlight' : ''
            }`}
            title={t('status.bgTerminalsHint')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openModal('background_terminals')}
          >
            {t('status.bgTerminals', { count: terminalCount })}
            {detachedCount > 0 && ` (${t('status.bgDetached', { count: detachedCount })})`}
          </button>
          <span>{t('pane.toggleModeHint')}</span>
        </div>
      </footer>
      <WorkspaceModals t={t} />

      {activeToast && (
        <div className="app-terminal-toast" role="status">
          <button
            type="button"
            className="app-terminal-toast__body"
            onClick={() => {
              const targetSessionId = activeToast.sessionId;
              useTerminalStore.getState().dismissToast(activeToast.id);
              const layout = useLayoutStore.getState();
              const loc = findWorkspaceLocationForSession(layout.workspaces, targetSessionId);
              if (loc) {
                layout.setPaneKind('normal', loc.paneId, loc.workspaceId);
                layout.selectTab(loc.paneId, loc.tabId, loc.workspaceId);
                const ws = useLayoutStore
                  .getState()
                  .workspaces.find((w) => w.id === loc.workspaceId);
                const tab = ws?.panes[loc.paneId]?.tabs.find((item) => item.id === loc.tabId);
                if (tab && tab.activeView !== 'terminal') {
                  useLayoutStore.getState().togglePaneMode(loc.paneId);
                }
                useTerminalStore.getState().clearSessionNotification(targetSessionId);
                terminalPool.focus(targetSessionId);
              } else {
                useUiStore.getState().openModal('background_terminals');
              }
            }}
          >
            <strong className="app-terminal-toast__title">{activeToast.title}</strong>
            <span className="app-terminal-toast__desc">{activeToast.body}</span>
          </button>
          <button
            type="button"
            className="app-notice-banner__close"
            aria-label={t('settings.close')}
            onClick={() => useTerminalStore.getState().dismissToast(activeToast.id)}
          >
            ✕
          </button>
        </div>
      )}
      <DragGhostOverlay t={t} />
      </div>
    </BackendProvider>
  );
}

export default App;
