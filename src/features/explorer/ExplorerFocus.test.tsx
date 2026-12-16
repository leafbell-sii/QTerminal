import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import type { DirListing } from '@/contracts/generated';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { useExplorerStore } from '@/stores/explorerStore';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';
import { ExplorerPane } from './ExplorerPane';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getTotalSize: () => count * estimateSize(),
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    scrollToIndex: () => {},
  }),
}));

function makeListing(path: string, fileName: string): DirListing {
  return {
    path,
    parentPath: 'C:\\',
    readTimeMs: 1,
    entries: [
      {
        name: fileName,
        path: `${path}\\${fileName}`,
        extension: 'txt',
        kind: 'file',
        sizeBytes: 12,
        modifiedMs: 1,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'ext:txt',
      },
    ],
  };
}

describe('ExplorerPane keyboard pane-focus synchronization regression', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
    useLayoutStore.getState().resetLayout();
    useExplorerStore.setState({ filterFocusRequest: null });
    useUiStore.getState().closeModal();
    vi.restoreAllMocks();
  });

  it('moves DOM focus on keyboard pane navigation so Esc does not leak to previous pane and filter typing works immediately', async () => {
    useLayoutStore.getState().resetLayout();
    useLayoutStore.getState().focusPaneByIndex(1);

    const api = {
      explorerListDir: vi.fn().mockImplementation(async (dirPath: string) => {
        if (dirPath.toLowerCase().includes('users')) {
          return makeListing(dirPath, 'beta.txt');
        }
        return makeListing(dirPath, 'alpha.txt');
      }),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    const renderTwoPanes = () => {
      const state = useLayoutStore.getState();
      const tab1 = getActiveTab(state.panes['pane-1'])!;
      const tab2 = getActiveTab(state.panes['pane-2'])!;
      const t = createTranslator('ko');
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <div data-test-pane="pane-1">
            <ExplorerPane paneId="pane-1" tab={tab1} t={t} />
          </div>
          <div data-test-pane="pane-2">
            <ExplorerPane paneId="pane-2" tab={tab2} t={t} />
          </div>
        </BackendProvider>,
      );
    };

    await act(async () => {
      renderTwoPanes();
      await Promise.resolve();
      await Promise.resolve();
    });

    const pane1Root = host.querySelector<HTMLDivElement>('[data-test-pane="pane-1"] .qt-explorer')!;
    const pane2Root = host.querySelector<HTMLDivElement>('[data-test-pane="pane-2"] .qt-explorer')!;

    // Focus is initially synced to pane-1. Plain typing 'a' must NOT open filter bar.
    expect(document.activeElement).toBe(pane1Root);
    await act(async () => {
      pane1Root.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true }),
      );
    });
    expect(
      host.querySelector('[data-test-pane="pane-1"] .qt-explorer-filterbar__input'),
    ).toBeNull();

    // Opening filter explicitly via Ctrl+Alt+F (requestFilterFocus) opens and auto-focuses input.
    await act(async () => {
      useExplorerStore.getState().requestFilterFocus('pane-1');
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const pane1Filter = host.querySelector<HTMLInputElement>(
      '[data-test-pane="pane-1"] .qt-explorer-filterbar__input',
    );
    expect(pane1Filter).not.toBeNull();
    expect(document.activeElement).toBe(pane1Filter);

    // Pressing Backspace inside the focused filter input must NOT navigate to parent directory.
    const initialPane1Path = getActiveTab(useLayoutStore.getState().panes['pane-1'])!.path;
    await act(async () => {
      pane1Filter!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          code: 'Backspace',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(getActiveTab(useLayoutStore.getState().panes['pane-1'])!.path).toBe(initialPane1Path);

    // Keyboard move to pane-2 (Ctrl+Alt+2 / Ctrl+Alt+Right equivalent in layoutStore)
    await act(async () => {
      useLayoutStore.getState().focusPaneInDirection('right');
    });

    // DOM focus must now be on pane-2, NOT stuck in pane-1's filter input
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-2');
    expect(document.activeElement).toBe(pane2Root);

    // Pressing Esc now targets pane-2 (document.activeElement), NOT pane-1's filter bar
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(
      host.querySelector('[data-test-pane="pane-1"] .qt-explorer-filterbar__input'),
    ).not.toBeNull();

    // Requesting filter on pane-2 opens & auto-focuses pane-2 filter input
    await act(async () => {
      useExplorerStore.getState().requestFilterFocus('pane-2');
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const pane2Filter = host.querySelector<HTMLInputElement>(
      '[data-test-pane="pane-2"] .qt-explorer-filterbar__input',
    );
    expect(pane2Filter).not.toBeNull();
    expect(document.activeElement).toBe(pane2Filter);

    act(() => {
      root.unmount();
    });
  });

  it('allows explorer shortcuts after focusing a checkbox, blocks Esc leak from ContextMenu, resets UI on same-path tab switch, and prevents button focus retention on mousedown', async () => {
    useLayoutStore.getState().resetLayout();
    useLayoutStore.getState().focusPaneByIndex(1);

    const api = {
      explorerListDir: vi.fn().mockResolvedValue(makeListing('C:\\', 'alpha.txt')),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');

    const renderWithTab = (tabId: string) => {
      const baseTab = getActiveTab(useLayoutStore.getState().panes['pane-1'])!;
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <ExplorerPane paneId="pane-1" tab={{ ...baseTab, id: tabId, path: 'C:\\' }} t={t} />
        </BackendProvider>,
      );
    };

    await act(async () => {
      renderWithTab('tab-a');
      await Promise.resolve();
      await Promise.resolve();
    });

    // 1. Focusing a checkbox must NOT block explorer shortcuts (Ctrl+Alt+F filter open)
    const checkbox = host.querySelector<HTMLInputElement>('.qt-explorer-checkbox')!;
    expect(checkbox).not.toBeNull();
    checkbox.focus();
    await act(async () => {
      useExplorerStore.getState().requestFilterFocus('pane-1');
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(host.querySelector('.qt-explorer-filterbar__input')).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector('.qt-explorer-filterbar__input'));

    // 2. ContextMenu Escape must close only the menu without closing the filter bar
    const row = host.querySelector<HTMLDivElement>('.qt-explorer-row')!;
    await act(async () => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    expect(host.querySelector('.qt-explorer-menu')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(host.querySelector('.qt-explorer-menu')).toBeNull();
    expect(host.querySelector('.qt-explorer-filterbar__input')).not.toBeNull();

    // 3. Toolbar/AddressBar buttons prevent focus retention on mousedown
    const refreshBtn = host.querySelector<HTMLButtonElement>('.qt-explorer-nav-btn[title="새로고침"]')!;
    const mdEvt = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    refreshBtn.dispatchEvent(mdEvt);
    expect(mdEvt.defaultPrevented).toBe(true);

    // 4. Switching to another tab with the exact same path resets filterOpen
    await act(async () => {
      renderWithTab('tab-b');
      await Promise.resolve();
    });
    expect(host.querySelector('.qt-explorer-filterbar__input')).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it('auto-arms first row on directory load and opens markdown directly in edit mode via Alt+Enter', async () => {
    useLayoutStore.getState().resetLayout();
    useLayoutStore.getState().focusPaneByIndex(1);

    const mdListing: DirListing = {
      path: 'C:\\docs',
      parentPath: 'C:\\',
      readTimeMs: 1,
      entries: [
        {
          name: 'notes.md',
          path: 'C:\\docs\\notes.md',
          extension: 'md',
          kind: 'file',
          sizeBytes: 18,
          modifiedMs: 1,
          isHidden: false,
          isReadOnly: false,
          isSystem: false,
          iconKey: 'ext:md',
        },
      ],
    };

    const api = {
      explorerListDir: vi.fn().mockResolvedValue(mdListing),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
      explorerReadFilePreview: vi.fn().mockResolvedValue({
        kind: 'text',
        content: '# Hello\nWorld',
        sizeBytes: 13,
        isReadOnly: false,
        lineEnding: 'LF',
        encoding: 'UTF-8',
      }),
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');
    const baseTab = getActiveTab(useLayoutStore.getState().panes['pane-1'])!;

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <ExplorerPane paneId="pane-1" tab={{ ...baseTab, path: 'C:\\docs' }} t={t} />
        </BackendProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // First row is auto-focused on directory load.
    const focusedRow = host.querySelector('.qt-explorer-row--focused');
    expect(focusedRow).not.toBeNull();

    // Pressing Alt+Enter immediately opens the markdown file in edit mode (textarea present).
    const explorerRoot = host.querySelector<HTMLDivElement>('.qt-explorer')!;
    await act(async () => {
      explorerRoot.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.explorerReadFilePreview).toHaveBeenCalledWith('C:\\docs\\notes.md', expect.any(Number));
    const textarea = host.querySelector<HTMLTextAreaElement>('.qt-viewer__textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.value).toBe('# Hello\nWorld');

    act(() => {
      root.unmount();
    });
  });
});
