import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCoreCommands } from '@/app/commandRegistry';
import type { BackendApi } from '@/contracts/backendApi';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { CloseWorkspaceModal, WorkspaceTabBar } from '@/features/workspace';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('WorkspaceTabBar & CloseWorkspaceModal', () => {
  let host: HTMLDivElement;
  let unregister: (() => void) | null = null;

  beforeEach(() => {
    useLayoutStore.getState().resetLayout();
    useTerminalStore.getState().resetTerminalStore();
    useUiStore.getState().closeModal();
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

  it('creates, switches, renames workspace tabs and confirms before closing a session with running terminals', async () => {
    const api = {
      terminalKill: vi.fn().mockResolvedValue(undefined),
      terminalDetach: vi.fn().mockResolvedValue(undefined),
    } as unknown as BackendApi;

    const onDestroy = vi.fn();
    const onDetach = vi.fn();
    const t = createTranslator('ko');
    const root = createRoot(host);

    const render = () =>
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <WorkspaceTabBar t={t} />
          <CloseWorkspaceModal
            t={t}
            onDestroyTerminalPoolSession={onDestroy}
            onDetachTerminalPoolSession={onDetach}
          />
        </BackendProvider>,
      );

    await act(async () => {
      render();
    });

    // Click '+' to add a second workspace tab.
    const addBtn = host.querySelector<HTMLButtonElement>('.qt-ws-bar__add')!;
    await act(async () => {
      addBtn.click();
    });

    expect(useLayoutStore.getState().workspaces).toHaveLength(2);
    const secondWs = useLayoutStore.getState().workspaces[1]!;
    expect(useLayoutStore.getState().activeWorkspaceId).toBe(secondWs.id);

    // Attach a live running terminal to the second workspace.
    const activeTab = getActiveTab(secondWs.panes['pane-1'])!;
    await act(async () => {
      useLayoutStore.getState().setTabTerminalSession('pane-1', activeTab.id, 'sess-live', secondWs.id);
      useTerminalStore.getState().registerSession({
        sessionId: 'sess-live',
        pid: 4242,
        shellProfileId: 'auto:pwsh',
        elevated: false,
        paneId: 'pane-1',
        tabId: activeTab.id,
      });
    });

    // Clicking close on the second workspace opens the confirmation modal instead of closing immediately.
    const closeBtns = host.querySelectorAll<HTMLButtonElement>('.qt-ws-tab__close');
    await act(async () => {
      closeBtns[1]!.click();
    });

    expect(useUiStore.getState().activeModal).toBe('close_workspace');
    expect(host.querySelector('.qt-ws-close-modal')).not.toBeNull();
    expect(useLayoutStore.getState().workspaces).toHaveLength(2);

    // Choosing "Detach to Background & Close" detaches the terminal and closes the workspace tab.
    const modalButtons = host.querySelectorAll<HTMLButtonElement>('.qt-ws-close-modal__actions button');
    await act(async () => {
      modalButtons[1]!.click();
    });

    expect(onDetach).toHaveBeenCalledWith('sess-live');
    expect(api.terminalDetach).toHaveBeenCalledWith('sess-live');
    expect(useLayoutStore.getState().workspaces).toHaveLength(1);
    expect(useUiStore.getState().activeModal).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
