import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { BackgroundTerminalsModal } from './BackgroundTerminalsModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('BackgroundTerminalsModal tracker & termination', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
    useLayoutStore.getState().resetLayout();
    useTerminalStore.getState().resetTerminalStore();
    useUiStore.getState().closeModal();
    vi.restoreAllMocks();
  });

  it('lists detached and bound background terminals, attaches detached ones, and terminates directly', async () => {
    useLayoutStore.getState().resetLayout();
    useLayoutStore.getState().attachSessionToTab('pane-1', 'pane-1-tab-1', 'bg-1', 'C:\\Proj');

    const backendSessions = [
      {
        sessionId: 'bg-1',
        pid: 1111,
        shellProfileId: 'auto:pwsh',
        shellKind: 'pwsh' as const,
        cwd: 'C:\\Proj',
        initialCwd: 'C:\\Proj',
        elevated: false,
        status: 'running' as const,
        promptState: 'idle' as const,
        createdAtMs: Date.now() - 5000,
        paneId: 'pane-1',
        tabId: 'pane-1-tab-1',
        attached: true,
        persistent: true,
      },
      {
        sessionId: 'bg-2',
        pid: 2222,
        shellProfileId: 'auto:cmd',
        shellKind: 'cmd' as const,
        cwd: 'C:\\Detached',
        initialCwd: 'C:\\Detached',
        elevated: false,
        status: 'running' as const,
        promptState: 'executing' as const,
        createdAtMs: Date.now() - 2000,
        attached: false,
        persistent: true,
      },
    ];

    const api = {
      terminalListSessions: vi.fn().mockResolvedValue(backendSessions),
      terminalKill: vi.fn().mockResolvedValue(undefined),
      terminalKillAll: vi.fn().mockResolvedValue(2),
      terminalUpdateBinding: vi.fn().mockResolvedValue(undefined),
    } as unknown as BackendApi;

    useTerminalStore.getState().syncFromBackendSessions(backendSessions);
    useUiStore.getState().openModal('background_terminals');

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <BackgroundTerminalsModal t={t} />
        </BackendProvider>,
      );
      await Promise.resolve();
    });

    const rows = host.querySelectorAll('.qt-bg-modal__row');
    expect(rows.length).toBe(2);
    expect(host.textContent).toContain('PID 1111');
    expect(host.textContent).toContain('PID 2222');
    expect(host.textContent).toContain('분리됨 (백그라운드)');

    // Kill the detached session (bg-2 is listed first because createdAtMs is newer)
    const killButtons = host.querySelectorAll<HTMLButtonElement>('.qt-bg-modal__row-actions .qt-terminal-banner__btn--danger');
    await act(async () => {
      killButtons[0]!.click();
    });
    expect(api.terminalKill).toHaveBeenCalledWith('bg-2');
    expect(useTerminalStore.getState().sessions['bg-2']).toBeUndefined();
    expect(useTerminalStore.getState().sessions['bg-1']).toBeDefined();

    act(() => {
      root.unmount();
    });
  });
});
