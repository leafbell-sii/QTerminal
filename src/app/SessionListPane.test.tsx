import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCoreCommands } from '@/app/commandRegistry';
import type { BackendApi } from '@/contracts/backendApi';
import { SessionListPane } from '@/features/sessions';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SessionListPane', () => {
  let host: HTMLDivElement;
  let unregister: (() => void) | null = null;

  beforeEach(() => {
    useLayoutStore.getState().resetLayout();
    useTerminalStore.getState().resetTerminalStore();
    host = document.createElement('div');
    document.body.appendChild(host);
    unregister = registerCoreCommands();
  });

  afterEach(() => {
    unregister?.();
    unregister = null;
    host.remove();
    vi.restoreAllMocks();
  });

  it('renders workspace terminal tree with color-coded statuses and focuses target terminal on click', async () => {
    const api = {
      terminalKill: vi.fn().mockResolvedValue(undefined),
      terminalListSessions: vi.fn().mockResolvedValue([]),
      terminalUpdateBinding: vi.fn().mockResolvedValue(undefined),
    } as unknown as BackendApi;

    const layout = useLayoutStore.getState();
    const ws1Id = layout.activeWorkspaceId;
    const p1Tab = getActiveTab(layout.panes['pane-1'])!;
    layout.setTabTerminalSession('pane-1', p1Tab.id, 'sess-exec', ws1Id);
    layout.setPaneKind('session_list', 'pane-2', ws1Id);

    useTerminalStore.getState().registerSession({
      sessionId: 'sess-exec',
      pid: 1234,
      shellProfileId: 'auto:pwsh',
      elevated: false,
      cwd: 'C:\\Work\\frontend',
      paneId: 'pane-1',
      tabId: p1Tab.id,
    });
    useTerminalStore.getState().setSessionPromptState('sess-exec', 'executing');

    const onFocus = vi.fn();
    const onDestroy = vi.fn();
    const t = createTranslator('ko');
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <SessionListPane
            paneId="pane-2"
            paneIndex={2}
            isZoomed={false}
            onHeaderContextMenu={() => {}}
            onFocusTerminalSession={onFocus}
            onDestroyTerminalPoolSession={onDestroy}
            t={t}
          />
        </BackendProvider>,
      );
    });

    const item = host.querySelector<HTMLDivElement>('.qt-session-item--executing');
    expect(item).not.toBeNull();
    expect(item?.textContent).toContain('frontend');

    await act(async () => {
      item!.click();
    });

    expect(onFocus).toHaveBeenCalledWith('sess-exec');
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-1');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-1'])?.activeView).toBe('terminal');

    act(() => {
      root.unmount();
    });
  });

  it('displays live TUI app title, clears it on backend sync, and dispatches terminal.popoutWt on popout button click', async () => {
    unregister?.();
    const popoutSpy = vi.fn();
    unregister = registerCoreCommands({ onPopoutToWindowsTerminal: popoutSpy });

    const api = {
      terminalKill: vi.fn().mockResolvedValue(undefined),
      terminalListSessions: vi.fn().mockResolvedValue([]),
      terminalUpdateBinding: vi.fn().mockResolvedValue(undefined),
    } as unknown as BackendApi;

    const layout = useLayoutStore.getState();
    const ws1Id = layout.activeWorkspaceId;
    const p1Tab = getActiveTab(layout.panes['pane-1'])!;
    layout.setTabTerminalSession('pane-1', p1Tab.id, 'bg-9', ws1Id);
    layout.setPaneKind('session_list', 'pane-2', ws1Id);

    useTerminalStore.getState().registerSession({
      sessionId: 'bg-9',
      pid: 9001,
      shellProfileId: 'auto:pwsh',
      elevated: false,
      persistent: true,
      title: 'Antigravity',
      cwd: 'C:\\Work\\app',
      paneId: 'pane-1',
      tabId: p1Tab.id,
    });

    const t = createTranslator('ko');
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <SessionListPane
            paneId="pane-2"
            paneIndex={2}
            isZoomed={false}
            onHeaderContextMenu={() => {}}
            onFocusTerminalSession={() => {}}
            onDestroyTerminalPoolSession={() => {}}
            t={t}
          />
        </BackendProvider>,
      );
    });

    expect(host.querySelector('.qt-session-item__shell')?.textContent).toBe('Antigravity');

    const popoutBtn = host.querySelector<HTMLButtonElement>(
      `button[title="${t('terminal.popoutWtHint')}"]`,
    );
    expect(popoutBtn).not.toBeNull();
    await act(async () => {
      popoutBtn!.click();
    });
    expect(popoutSpy).toHaveBeenCalledWith('bg-9');

    // Sync from backend without `title` must reset back to default 'Terminal'
    await act(async () => {
      useTerminalStore.getState().syncFromBackendSessions([
        {
          sessionId: 'bg-9',
          pid: 9001,
          shellProfileId: 'auto:pwsh',
          shellKind: 'pwsh',
          cwd: 'C:\\Work\\app',
          initialCwd: 'C:\\Work\\app',
          elevated: false,
          status: 'running',
          promptState: 'idle',
          createdAtMs: Date.now(),
          paneId: 'pane-1',
          tabId: p1Tab.id,
          attached: true,
          persistent: true,
        },
      ]);
    });
    expect(host.querySelector('.qt-session-item__shell')?.textContent).toBe('Terminal');

    act(() => {
      root.unmount();
    });
  });
});
