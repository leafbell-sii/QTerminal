import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import type { DirListing } from '@/contracts/generated';
import type { PaneTab } from '@/domain/layout';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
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

function makeTab(path = 'C:\\work'): PaneTab {
  return {
    id: 'tab-1',
    path,
    history: [path],
    historyIndex: 0,
    activeView: 'explorer',
    shellProfileId: 'auto:pwsh',
    elevated: false,
    keepAliveOnSwitch: true,
    syncLocked: false,
    terminalSessionId: null,
    pendingSyncPath: null,
  };
}

function makeListing(): DirListing {
  return {
    path: 'C:\\work',
    parentPath: 'C:\\',
    readTimeMs: 1,
    entries: [
      {
        name: 'subA',
        path: 'C:\\work\\subA',
        extension: '',
        kind: 'directory',
        sizeBytes: 0,
        modifiedMs: 1,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'dir',
      },
      {
        name: 'readme.txt',
        path: 'C:\\work\\readme.txt',
        extension: 'txt',
        kind: 'file',
        sizeBytes: 10,
        modifiedMs: 1,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'ext:txt',
      },
    ],
  };
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ExplorerPane right-click create & modal keyboard isolation regression', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
  });

  it('creates new folder inside the right-clicked directory and keeps typing inside CreateItemModal', async () => {
    const explorerCreateDir = vi.fn().mockResolvedValue({
      createdPath: 'C:\\work\\subA\\alpha',
    });
    const explorerCreateFile = vi.fn().mockResolvedValue({
      createdPath: 'C:\\work\\subA\\note.txt',
    });
    const api = {
      explorerListDir: vi.fn((path: string) =>
        Promise.resolve(
          path === 'C:\\work'
            ? makeListing()
            : { path, parentPath: 'C:\\work', readTimeMs: 1, entries: [] },
        ),
      ),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
      explorerCreateDir,
      explorerCreateFile,
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend={true}>
          <ExplorerPane paneId="pane-1" tab={makeTab('C:\\work')} t={t} />
        </BackendProvider>,
      );
    });

    const folderRow = Array.from(host.querySelectorAll<HTMLElement>('[data-folder-path]')).find(
      (el) => el.dataset.folderPath === 'C:\\work\\subA',
    );
    expect(folderRow).toBeDefined();

    // Right-click on subfolder row `subA`
    await act(async () => {
      folderRow!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }),
      );
    });

    const newFolderBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('.qt-explorer-menu__item')).find(
      (btn) => btn.textContent?.includes(t('explorer.menuNewFolder')),
    );
    expect(newFolderBtn).toBeDefined();

    await act(async () => {
      newFolderBtn!.click();
    });

    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('C:\\work\\subA');

    const modalInput = dialog!.querySelector<HTMLInputElement>('input');
    expect(modalInput).not.toBeNull();
    expect(document.activeElement).toBe(modalInput);

    // Typing a character inside CreateItemModal must NOT open the explorer filter bar or steal focus.
    await act(async () => {
      const keyEvt = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      modalInput!.dispatchEvent(keyEvt);
      expect(keyEvt.defaultPrevented).toBe(false);
    });

    expect(host.querySelector('.qt-explorer-filterbar')).toBeNull();
    expect(document.activeElement).toBe(modalInput);

    // Update name and submit with Enter
    await act(async () => {
      setInputValue(modalInput!, 'alpha');
    });
    await act(async () => {
      modalInput!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
      );
    });

    expect(explorerCreateDir).toHaveBeenCalledTimes(1);
    expect(explorerCreateDir).toHaveBeenCalledWith('C:\\work\\subA', 'alpha');

    await act(async () => {
      root.unmount();
    });
  });

  it('creates new file in current directory when right-clicking empty viewport space', async () => {
    const explorerCreateFile = vi.fn().mockResolvedValue({
      createdPath: 'C:\\work\\hello.txt',
    });
    const api = {
      explorerListDir: vi.fn().mockResolvedValue(makeListing()),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
      explorerCreateDir: vi.fn(),
      explorerCreateFile,
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend={true}>
          <ExplorerPane paneId="pane-1" tab={makeTab('C:\\work')} t={t} />
        </BackendProvider>,
      );
    });

    const viewport = host.querySelector<HTMLElement>('.qt-explorer-viewport');
    expect(viewport).not.toBeNull();

    await act(async () => {
      viewport!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 200 }),
      );
    });

    const newFileBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('.qt-explorer-menu__item')).find(
      (btn) => btn.textContent?.includes(t('explorer.menuNewFile')),
    );
    expect(newFileBtn).toBeDefined();

    await act(async () => {
      newFileBtn!.click();
    });

    const modalInput = host.querySelector<HTMLInputElement>('[role="dialog"] input');
    expect(modalInput).not.toBeNull();
    await act(async () => {
      setInputValue(modalInput!, 'hello.txt');
    });
    await act(async () => {
      modalInput!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
      );
    });

    expect(explorerCreateFile).toHaveBeenCalledTimes(1);
    expect(explorerCreateFile).toHaveBeenCalledWith('C:\\work', 'hello.txt');

    await act(async () => {
      root.unmount();
    });
  });
});
