import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import type { DirListing } from '@/contracts/generated';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { useExplorerStore } from '@/stores/explorerStore';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { DEFAULT_APP_SETTINGS, useSettingsStore } from '@/stores/settingsStore';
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

function makeListing(path: string): DirListing {
  return {
    path,
    parentPath: 'C:\\',
    readTimeMs: 1,
    entries: [
      {
        name: 'alpha',
        path: `${path}\\alpha`,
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
        name: 'a.txt',
        path: `${path}\\a.txt`,
        extension: 'txt',
        kind: 'file',
        sizeBytes: 12,
        modifiedMs: 1,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'ext:txt',
      },
      {
        name: 'z.txt',
        path: `${path}\\z.txt`,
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

describe('ExplorerPane in-root pinned items UI & global priority toggle', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
    useLayoutStore.getState().resetLayout();
    useSettingsStore.getState().setSettings(DEFAULT_APP_SETTINGS);
    useExplorerStore.setState({
      prioritizePinnedItems: true,
      pinnedItemsByDir: {},
      filterFocusRequest: null,
    });
    vi.restoreAllMocks();
  });

  it('pins a file to absolute top via inline button, toggles priority ON/OFF globally, and supports Alt+P', async () => {
    useLayoutStore.getState().resetLayout();
    useLayoutStore.getState().setTabPath('pane-1', 'C:\\Work');
    useLayoutStore.getState().focusPaneByIndex(1);

    const settingsSave = vi.fn().mockResolvedValue(undefined);
    const api = {
      explorerListDir: vi.fn().mockResolvedValue(makeListing('C:\\Work')),
      explorerWatchDir: vi.fn().mockResolvedValue(undefined),
      explorerUnwatchDir: vi.fn().mockResolvedValue(undefined),
      onFsDirChanged: vi.fn().mockResolvedValue(() => {}),
      settingsSave,
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');
    const tab = getActiveTab(useLayoutStore.getState().panes['pane-1'])!;

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend={true}>
          <ExplorerPane paneId="pane-1" tab={tab} t={t} />
        </BackendProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const getRowNames = () =>
      Array.from(host.querySelectorAll<HTMLElement>('.qt-explorer-name-text')).map(
        (el) => el.textContent,
      );

    expect(getRowNames()).toEqual(['alpha', 'a.txt', 'z.txt']);

    // Click inline pin button on z.txt (3rd row) -> z.txt moves to absolute top (above folder alpha!)
    const pinButtons = host.querySelectorAll<HTMLButtonElement>('.qt-explorer-pin-btn');
    expect(pinButtons).toHaveLength(3);
    await act(async () => {
      pinButtons[2]!.click();
      await Promise.resolve();
    });

    expect(getRowNames()).toEqual(['z.txt', 'alpha', 'a.txt']);
    expect(settingsSave).toHaveBeenCalled();

    // Toggle global priority sort OFF via AddressBar 📌 button -> reverts to standard order
    const priorityBtn = host.querySelector<HTMLButtonElement>('button[aria-pressed="true"].qt-explorer-nav-btn');
    expect(priorityBtn).not.toBeNull();
    await act(async () => {
      priorityBtn!.click();
      await Promise.resolve();
    });

    expect(getRowNames()).toEqual(['alpha', 'a.txt', 'z.txt']);

    // Toggle priority sort back ON -> z.txt returns to top
    await act(async () => {
      priorityBtn!.click();
      await Promise.resolve();
    });
    expect(getRowNames()).toEqual(['z.txt', 'alpha', 'a.txt']);

    // Focused row tracked 'alpha' -> Alt+P pins 'alpha' (pinned folder 'alpha' precedes pinned file 'z.txt')
    const explorerEl = host.querySelector<HTMLDivElement>('.qt-explorer')!;
    await act(async () => {
      explorerEl.focus();
      explorerEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', altKey: true, bubbles: true }),
      );
      await Promise.resolve();
    });
    expect(getRowNames()).toEqual(['alpha', 'z.txt', 'a.txt']);

    // Pressing Alt+P again unpins 'alpha'
    await act(async () => {
      explorerEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', altKey: true, bubbles: true }),
      );
      await Promise.resolve();
    });
    expect(getRowNames()).toEqual(['z.txt', 'alpha', 'a.txt']);

    await act(async () => {
      root.unmount();
    });
  });
});
